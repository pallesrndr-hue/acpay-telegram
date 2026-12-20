
require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const fs = require("fs");
const path = require("path");

const ADMIN_ID = Number(process.env.ADMIN_ID);

if (!process.env.BOT_TOKEN || !ADMIN_ID) {
    throw new Error("Check BOT_TOKEN and ADMIN_ID in .env");
}

const bot = new TelegramBot(process.env.BOT_TOKEN, {
    polling: true
});

const file = path.join(__dirname, "users.json");

let users = new Set(
    fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, "utf8"))
        : []
);

function saveUsers() {
    fs.writeFileSync(file, JSON.stringify([...users]));
}

bot.onText(/^\/start$/, async (msg) => {
    if (msg.chat.type !== "private") return;

    users.add(msg.chat.id);
    saveUsers();

    await bot.sendMessage(
        msg.chat.id,
        "Welcome to ACPay.online!\nYou will receive official updates here."
    );
});

bot.onText(/^\/stop$/, async (msg) => {
    users.delete(msg.chat.id);
    saveUsers();
    await bot.sendMessage(msg.chat.id, "You have unsubscribed.");
});

bot.on("message", async (msg) => {
    if (msg.chat.type !== "private") return;
    if (msg.from.id !== ADMIN_ID) return;
    if (msg.text?.startsWith("/")) return;

    let sent = 0;
    let failed = 0;

    for (const id of [...users]) {
        if (id === msg.chat.id) continue;

        try {
            await bot.copyMessage(
                id,
                msg.chat.id,
                msg.message_id,
                {
                    reply_markup: {
                        inline_keyboard: [[
                            { text: "❤️", callback_data: "heart" },
                            { text: "👍", callback_data: "like" },
                            { text: "🔥", callback_data: "fire" }
                        ]]
                    }
                }
            );
            sent++;
        } catch (error) {
            failed++;
        }

        await new Promise(r => setTimeout(r, 100));
    }

    await bot.sendMessage(
        msg.chat.id,
        `Broadcast completed!\nSent: ${sent}\nFailed: ${failed}`
    );
});

bot.on("callback_query", async (query) => {
    await bot.answerCallbackQuery(query.id, {
        text: "Thank you for your reaction!"
    });
});

bot.on("polling_error", (error) => {
    console.error("Polling error:", error.response?.body?.description || error.code);
});

console.log("ACPay Telegram Bot is running!");

