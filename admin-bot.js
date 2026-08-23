/**
 * DOSTON USTOZ UCHUN ADMIN BOT (1-BOT)
 * --------------------------------------
 * Vazifasi:
 * - Faqat Doston ustoz (ADMIN_CHAT_ID) dan kelgan xabarlarni qabul qiladi
 * - Xabar matn, rasm yoki fayl (hujjat) bo'lishi mumkin
 * - Qabul qilingan xabarni Supabase "students" jadvalidagi barcha
 *   telegram_chat_id'lar bo'yicha 2-BOT orqali ota-onalarga yuboradi
 *
 * MUHIM: Bu yerda ikkita bot ishlatiladi:
 *   1) ADMIN_BOT_TOKEN -> Doston ustozdan xabar qabul qilish uchun (polling)
 *   2) PARENT_BOT_TOKEN -> ota-onalarga yuborish uchun (faqat yuborish, polling shart emas)
 *   Chunki ota-onalar 2-botni /start qilishgan, shuning uchun ularga faqat
 *   2-bot orqaligina xabar yetkazish mumkin.
 *
 * O'RNATISH:
 *   npm install node-telegram-bot-api @supabase/supabase-js dotenv
 *
 * .env FAYLGA QO'SHIMCHA:
 *   ADMIN_BOT_TOKEN=doston_ustoz_boti_tokeni
 *   PARENT_BOT_TOKEN=ota_onalar_boti_tokeni   (parent-bot.js dagi BOT_TOKEN bilan bir xil)
 *   ADMIN_CHAT_ID=123456789   (Doston ustozning shaxsiy Telegram chat_id raqami)
 *
 * ADMIN_CHAT_ID NI TOPISH:
 *   Doston ustoz @userinfobot ga /start yozsa, u yerda "Id" qatorida chat_id chiqadi.
 *
 * ISHGA TUSHIRISH:
 *   node admin-bot.js
 */

require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const { createClient } = require('@supabase/supabase-js');

const ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN;
const PARENT_BOT_TOKEN = process.env.PARENT_BOT_TOKEN;
const ADMIN_CHAT_ID = Number(process.env.ADMIN_CHAT_ID);

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

// Doston ustozdan xabar qabul qilish uchun bot (polling yoqilgan)
const adminBot = new TelegramBot(ADMIN_BOT_TOKEN, { polling: true });

// Ota-onalarga yuborish uchun bot (faqat sendMessage/sendPhoto/sendDocument uchun, polling kerak emas)
const senderBot = new TelegramBot(PARENT_BOT_TOKEN, { polling: false });

// ---------- Doston ustozdan kelgan har qanday xabarni tekshirish ----------
adminBot.on('message', async (msg) => {
  const chatId = msg.chat.id;

  // Faqat Doston ustozga ruxsat
  if (chatId !== ADMIN_CHAT_ID) {
    adminBot.sendMessage(chatId, "⛔ Kechirasiz, bu bot faqat administrator uchun.");
    return;
  }

  // /start yoki boshqa komandalarni e'tiborsiz qoldiramiz
  if (msg.text && msg.text.startsWith('/')) {
    if (msg.text === '/start') {
      adminBot.sendMessage(
        chatId,
        "Assalomu alaykum, Doston ustoz!\n\nBu botga yozgan har qanday xabaringiz (matn, rasm yoki fayl) avtomatik ravishda barcha ota-onalarga yuboriladi.\n\nXabaringizni yozing yoki yuklang 👇"
      );
    }
    return;
  }

  // Yuborishdan oldin tasdiqlash so'raymiz (tasodifiy xabar ketib qolmasligi uchun)
  const preview = buildPreviewText(msg);
  await adminBot.sendMessage(chatId, `Quyidagi xabar barcha ota-onalarga yuborilsinmi?\n\n${preview}`, {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Ha, yuborish", callback_data: `send_${msg.message_id}` },
          { text: "❌ Bekor qilish", callback_data: `cancel_${msg.message_id}` },
        ],
      ],
    },
  });

  // Xabarni vaqtincha saqlab turamiz (message_id bo'yicha)
  pendingMessages[msg.message_id] = msg;
});

const pendingMessages = {}; // { message_id: originalMsg }

function buildPreviewText(msg) {
  if (msg.text) return `📝 Matn:\n"${msg.text}"`;
  if (msg.photo) return `🖼 Rasm${msg.caption ? ` (izoh: "${msg.caption}")` : ''}`;
  if (msg.document) return `📎 Fayl: ${msg.document.file_name}${msg.caption ? ` (izoh: "${msg.caption}")` : ''}`;
  return "Noma'lum turdagi xabar";
}

// ---------- Tasdiqlash tugmalari ----------
adminBot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;

  if (data.startsWith('send_')) {
    const msgId = Number(data.replace('send_', ''));
    const originalMsg = pendingMessages[msgId];

    if (originalMsg) {
      adminBot.sendMessage(chatId, "⏳ Yuborilmoqda...");
      const { successCount, failCount } = await broadcastToParents(originalMsg);
      adminBot.sendMessage(
        chatId,
        `✅ Yuborildi!\n\n👨‍👩‍👧 Yetkazildi: ${successCount} ta ota-onaga\n${failCount > 0 ? `⚠️ Yetkazilmadi: ${failCount} ta (bot bloklangan bo'lishi mumkin)` : ''}`
      );
      delete pendingMessages[msgId];
    }
  } else if (data.startsWith('cancel_')) {
    const msgId = Number(data.replace('cancel_', ''));
    delete pendingMessages[msgId];
    adminBot.sendMessage(chatId, "❌ Bekor qilindi.");
  }

  adminBot.answerCallbackQuery(query.id);
});

// ---------- Barcha ota-onalarga yuborish ----------
// MUHIM: Bu jurnalda alohida "students" jadvali yo'q — hammasi "journal"
// jadvalidagi yagona qatorda (id="main"), "data" ustunida JSON ko'rinishida.
// Shuning uchun avval shu qatorni o'qib, ichidagi barcha guruhlar bo'ylab
// telegramChatId maydoni to'ldirilgan o'quvchilarni yig'ib olamiz.
async function broadcastToParents(msg) {
  const { data: row, error } = await supabase
    .from('journal')
    .select('data')
    .eq('id', 'main')
    .maybeSingle();

  if (error || !row || !row.data || !row.data.groups) {
    console.error('Supabase xatolik yoki journal topilmadi:', error && error.message);
    return { successCount: 0, failCount: 0 };
  }

  const chatIds = [];
  for (const group of row.data.groups) {
    for (const student of group.students) {
      if (student.telegramChatId) chatIds.push(student.telegramChatId);
    }
  }

  // Bir xil chat_id (bir ota-onada bir nechta farzand bo'lishi mumkin) takrorlanmasligi uchun
  const uniqueChatIds = [...new Set(chatIds)];

  let successCount = 0;
  let failCount = 0;

  for (const parentChatId of uniqueChatIds) {
    try {
      if (msg.text) {
        await senderBot.sendMessage(parentChatId, `📢 Doston ustozdan xabar:\n\n${msg.text}`);
      } else if (msg.photo) {
        // Eng katta o'lchamdagi rasmni olamiz
        const fileId = msg.photo[msg.photo.length - 1].file_id;
        await senderBot.sendPhoto(parentChatId, fileId, {
          caption: msg.caption ? `📢 Doston ustozdan:\n\n${msg.caption}` : '📢 Doston ustozdan yangi rasm',
        });
      } else if (msg.document) {
        await senderBot.sendDocument(parentChatId, msg.document.file_id, {
          caption: msg.caption ? `📢 Doston ustozdan:\n\n${msg.caption}` : '📢 Doston ustozdan yangi fayl',
        });
      }
      successCount++;
    } catch (err) {
      console.error(`Chat ${parentChatId} ga yuborishda xatolik:`, err.message);
      failCount++;
    }

    // Telegram rate-limit (bir soniyada ~30 xabar) ga tushib qolmaslik uchun kichik pauza
    await sleep(40);
  }

  return { successCount, failCount };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

console.log('Admin bot (Doston ustoz uchun) ishga tushdi...');
