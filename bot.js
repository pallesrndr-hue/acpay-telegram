require("dotenv").config();

const express = require("express");
const { Pool } = require("pg");

const app = express();
app.use(express.json());

const TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = Number(process.env.ADMIN_ID);
const SECRET = process.env.WEBHOOK_SECRET;
const PORT = process.env.PORT || 3000;

if (!TOKEN || !ADMIN_ID || !SECRET || !process.env.DATABASE_URL) {
  throw new Error("Missing environment variables");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});
async function telegram(method, data) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let response;

    try {
      response = await fetch(
        `https://api.telegram.org/bot${TOKEN}/${method}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
          signal: AbortSignal.timeout(15000)
        }
      );
    } catch (error) {
      const code = error.cause?.code || error.name;

      console.error("Telegram connection:", method, code);

      const retryable = [
        "UND_ERR_CONNECT_TIMEOUT",
        "ECONNREFUSED",
        "EAI_AGAIN",
        "ENETUNREACH"
      ].includes(code);

      if (!retryable || attempt === 3) throw error;

      await new Promise(r => setTimeout(r, 2000));
      continue;
    }

    const result = await response.json();

    if (!result.ok) {
      throw new Error(result.description);
    }

    return result.result;
  }
}

async function send(chat_id, text) {
  return telegram("sendMessage", { chat_id, text });
}

app.get("/", (req, res) => {
  res.send("ACPay Telegram Bot is running!");
});

app.post("/webhook", async (req, res) => {
  if (
    req.get("X-Telegram-Bot-Api-Secret-Token") !== SECRET
  ) {
    return res.sendStatus(403);
  }

  res.sendStatus(200);

  try {
    const update = req.body;
    if (update.callback_query) {
  const q = update.callback_query;

  if (
    q.message?.chat?.type === "private" &&
    q.message.chat.id === q.from.id &&
    ["heart", "like", "fire"].includes(q.data)
  ) {
    await pool.query(`
      INSERT INTO reactions (chat_id, message_id, emoji)
      VALUES ($1, $2, $3)
      ON CONFLICT (chat_id, message_id)
      DO UPDATE SET emoji = EXCLUDED.emoji
    `, [q.from.id, q.message.message_id, q.data]);
  }

  await telegram("answerCallbackQuery", {
    callback_query_id: q.id,
    text: "Thank you for your reaction!"
  });

  return;
}

    const msg = update.message;

    if (!msg || msg.chat.type !== "private") return;

    const id = msg.chat.id;

    if (msg.text === "/start") {
      await pool.query(
        "INSERT INTO subscribers(chat_id) VALUES($1) ON CONFLICT DO NOTHING",
        [id]
      );

      await send(
        id,
        "Welcome to ACPay.online!\nYou will receive official updates here."
      );
      return;
    }

    if (msg.text === "/stop") {
      await pool.query(
        "DELETE FROM subscribers WHERE chat_id=$1",
        [id]
      );

      await send(id, "You have unsubscribed.");
      return;
    }
if (msg.from.id !== ADMIN_ID) return;
if (msg.text === "/userlist") {
  const { rows } = await pool.query(
    "SELECT chat_id, created_at FROM subscribers WHERE chat_id <> $1 ORDER BY created_at DESC",
    [ADMIN_ID]
  );

  if (!rows.length) {
    await send(id, "No subscribers found.");
    return;
  }

  await send(id, `👥 Total Subscribers: ${rows.length}`);

  for (const user of rows) {
    let name = "Unavailable";
    let username = "Unavailable";

    try {
      const chat = await telegram("getChat", {
        chat_id: user.chat_id
      });

      name = [chat.first_name, chat.last_name]
        .filter(Boolean).join(" ") || "Unavailable";

      username = chat.username
        ? `@${chat.username}` : "Not set";
    } catch {}

    await send(id,
      `👤 Name: ${name}\n` +
      `🔗 Username: ${username}\n` +
      `🆔 Telegram ID: ${user.chat_id}\n` +
      `📅 Joined: ${new Date(user.created_at).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata"
      })}`
    );
  }

  return;
}

if (["/users", "/today", "/stats"].includes(msg.text)) {

  const { rows: stats } = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (
        WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date =
        (NOW() AT TIME ZONE 'Asia/Kolkata')::date
      ) AS today,
      COUNT(*) FILTER (
        WHERE created_at >= NOW() - INTERVAL '7 days'
      ) AS weekly
    FROM subscribers
    WHERE chat_id <> $1
  `, [ADMIN_ID]);

  const s = stats[0];

  if (msg.text === "/users") {
    await send(id, `👥 Total Subscribers: ${s.total}`);
  }

  if (msg.text === "/today") {
    await send(id, `📅 Today's Subscribers: ${s.today}`);
  }

  if (msg.text === "/stats") {
    await send(id,
      `📊 ACPay Statistics\n\n` +
      `👥 Total Subscribers: ${s.total}\n` +
      `📅 Today Joined: ${s.today}\n` +
      `📈 Last 7 Days: ${s.weekly}`
    );
  }

  return;
}
if (msg.text === "/reactions") {
  const { rows } = await pool.query(`
    SELECT
      COUNT(*) FILTER (WHERE emoji = 'heart') AS hearts,
      COUNT(*) FILTER (WHERE emoji = 'like') AS likes,
      COUNT(*) FILTER (WHERE emoji = 'fire') AS fires
    FROM reactions
  `);

  const r = rows[0];

  await send(id,
    `📊 ACPay Reactions\n\n` +
    `❤️ Hearts: ${r.hearts}\n` +
    `👍 Likes: ${r.likes}\n` +
    `🔥 Fires: ${r.fires}`
  );

  return;
}

if (msg.text === "/help") {
  await send(id,
    "⚙️ ACPay Admin Commands\n\n" +
    "/users - Total Subscribers\n" +
    "/today - Today's Subscribers\n" +
    "/stats - Complete Statistics\n" +
    "/reactions - Total Reactions\n" +
"/lastupdate - Last Broadcast Report\n" +
    "/help - Admin Commands"
  );
  return;
}
if (msg.text === "/lastupdate") {
  const { rows } = await pool.query(`
    SELECT sent, failed, created_at
    FROM broadcast_history
    ORDER BY id DESC
    LIMIT 1
  `);

  if (!rows.length) {
    await send(id, "No broadcast history available.");
    return;
  }

  const b = rows[0];

  const date = new Date(b.created_at).toLocaleString(
    "en-IN",
    { timeZone: "Asia/Kolkata" }
  );

  await send(id,
    `📢 Last Broadcast\n\n` +
    `📅 Date & Time: ${date}\n` +
    `✅ Sent: ${b.sent}\n` +
    `❌ Failed: ${b.failed}`
  );

  return;
}

if (msg.text?.startsWith("/")) return;
  

    const { rows } = await pool.query(
      "SELECT chat_id FROM subscribers"
    );

    let sent = 0;
    let failed = 0;

    for (const user of rows) {
      if (Number(user.chat_id) === id) continue;

      try {
        await telegram("copyMessage", {
          chat_id: user.chat_id,
          from_chat_id: id,
          message_id: msg.message_id,
          reply_markup: {
            inline_keyboard: [
              [
                { text: "❤️", callback_data: "heart" },
                { text: "👍", callback_data: "like" },
                { text: "🔥", callback_data: "fire" }
              ]
            ]
          }
        });

        sent++;
      } catch {
        failed++;
      }

      await new Promise(r => setTimeout(r, 100));
    }
        await pool.query(
      "INSERT INTO broadcast_history (sent, failed) VALUES ($1, $2)",
      [sent, failed]
    );

    await send(
      id,
      `Broadcast completed!\nSent: ${sent}\nFailed: ${failed}`
    );

  } catch (error) {
    console.error("Bot error:", error.message);
  }
});

async function start() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS subscribers (
      chat_id BIGINT PRIMARY KEY,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`
  CREATE TABLE IF NOT EXISTS reactions (
    chat_id BIGINT NOT NULL,
    message_id BIGINT NOT NULL,
    emoji TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (chat_id, message_id)
  )
`);

await pool.query(`
  CREATE TABLE IF NOT EXISTS broadcast_history (
    id BIGSERIAL PRIMARY KEY,
    sent INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )
`);

  console.log("Neon database connected!");

  app.listen(PORT, "0.0.0.0", () => {
    console.log("ACPay Telegram Bot is running!");
  });
}

start().catch(error => {
  console.error(error.message);
  process.exit(1);
});