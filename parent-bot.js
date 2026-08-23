/**
 * OTA-ONALAR UCHUN TELEGRAM BOT (TO'G'RILANGAN VERSIYA)
 * --------------------------------------------------------
 * MUHIM: Sizning jurnalingizda alohida "students" jadvali YO'Q.
 * Hamma narsa "journal" jadvalida, bitta qatorda (id="main"),
 * "data" ustunida JSON ko'rinishida saqlanadi:
 *   data = { groups: [ { id, name, students: [ {id, fullName, parentName,
 *            studentPhone, parentPhone, school, grade, telegramChatId } ] } ], payments: {} }
 *
 * Shuning uchun bot Supabase'dan "students" jadvalini emas, balki
 * "journal" jadvalidagi yagona qatorni o'qiydi/yangilaydi.
 *
 * Vazifasi:
 * 1) /start bosilganda "Ro'yxatdan o'tish" tugmasi chiqadi
 * 2) Kanalga (@matematika8508) obuna bo'lganini tekshiradi
 * 3) Obuna bo'lsa — savol-javob orqali ma'lumot yig'adi:
 *    Ism familiya -> Ota-ona ismi -> O'quvchi telefon -> Ota-ona telefon -> Maktabi -> Sinfi
 * 4) O'quvchi telefon raqami orqali journal ichidan mos o'quvchini qidiradi:
 *    - Topilsa: o'sha o'quvchining maydonlarini yangilaydi va telegramChatId qo'shadi
 *    - Topilmasa: birinchi bo'sh joyga (fullName bo'sh bo'lgan slotga) yozadi
 *
 * O'RNATISH:
 *   npm init -y
 *   npm install node-telegram-bot-api @supabase/supabase-js dotenv
 *
 * .env FAYL:
 *   BOT_TOKEN=ota_onalar_boti_tokeni
 *   SUPABASE_URL=https://srgxxksztfhfxxyiolgm.supabase.co
 *   SUPABASE_SERVICE_KEY=service_role_kaliti   (anon emas!)
 *   CHANNEL_USERNAME=@matematika8508
 *
 * ISHGA TUSHIRISH:
 *   node parent-bot.js
 */

require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const { createClient } = require('@supabase/supabase-js');

const BOT_TOKEN = process.env.BOT_TOKEN;
const CHANNEL_USERNAME = process.env.CHANNEL_USERNAME || '@matematika8508';
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

const userStates = {}; // { chatId: { step, data: {} } }

const STEPS = [
  { key: 'full_name', question: "👤 O'quvchining ism familiyasini kiriting:\n(Masalan: Jo'rayeva Madina)" },
  { key: 'parent_name', question: "👨‍👩‍👧 Ota-onaning ismini kiriting:" },
  { key: 'student_phone', question: "📞 O'quvchining telefon raqamini kiriting:\n(Masalan: +998901234567)" },
  { key: 'parent_phone', question: "📞 Ota-onaning telefon raqamini kiriting:\n(Masalan: +998901234567)" },
  { key: 'school', question: "🏫 O'quvchi o'qiydigan maktabni kiriting:\n(Masalan: 41-Maktab)" },
  { key: 'grade', question: "🎓 O'quvchining sinfini kiriting:\n(Masalan: 11)" },
];

// ---------- Telefon raqamlarni solishtirish uchun normalizatsiya ----------
function normalizePhone(phone) {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  return digits.slice(-9);
}

// ---------- /start ----------
bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  delete userStates[chatId];

  bot.sendMessage(
    chatId,
    "Assalomu alaykum! 👋\n\nBu bot orqali farzandingizning davomati, baholari va boshqa ma'lumotlaridan xabardor bo'lib turasiz.\n\nDavom etish uchun ro'yxatdan o'ting:",
    {
      reply_markup: {
        inline_keyboard: [[{ text: "📝 Ro'yxatdan o'tish", callback_data: 'register_start' }]],
      },
    }
  );
});

// ---------- Tugma bosilganda ----------
bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;

  if (data === 'register_start') {
    await checkSubscriptionAndProceed(chatId);
  } else if (data === 'check_subscription') {
    await checkSubscriptionAndProceed(chatId, true);
  }

  bot.answerCallbackQuery(query.id);
});

// ---------- Obunani tekshirish ----------
async function checkSubscriptionAndProceed(chatId) {
  try {
    const member = await bot.getChatMember(CHANNEL_USERNAME, chatId);
    const subscribed = ['member', 'administrator', 'creator'].includes(member.status);

    if (subscribed) {
      userStates[chatId] = { step: 0, data: {} };
      bot.sendMessage(chatId, "✅ Obuna tasdiqlandi! Endi ma'lumotlaringizni kiriting.");
      bot.sendMessage(chatId, STEPS[0].question);
    } else {
      bot.sendMessage(
        chatId,
        `❗ Ro'yxatdan o'tish uchun avval kanalga obuna bo'ling:\n${CHANNEL_USERNAME}\n\nObuna bo'lgandan so'ng "Tekshirish" tugmasini bosing.`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "📢 Kanalga o'tish", url: `https://t.me/${CHANNEL_USERNAME.replace('@', '')}` }],
              [{ text: "✅ Tekshirish", callback_data: 'check_subscription' }],
            ],
          },
        }
      );
    }
  } catch (err) {
    console.error('Obuna tekshirishda xatolik:', err.message);
    bot.sendMessage(chatId, "⚠️ Obunani tekshirishda xatolik yuz berdi. Iltimos, birozdan so'ng qayta urinib ko'ring.");
  }
}

// ---------- Matnli javoblar ----------
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text;

  if (!text || text.startsWith('/')) return;
  const state = userStates[chatId];
  if (!state) return;

  const currentStep = STEPS[state.step];
  state.data[currentStep.key] = text.trim();
  state.step += 1;

  if (state.step < STEPS.length) {
    bot.sendMessage(chatId, STEPS[state.step].question);
  } else {
    await saveToJournal(chatId, state.data);
    delete userStates[chatId];
  }
});

// ---------- Journal JSON ichiga yozish ----------
async function saveToJournal(chatId, formData) {
  try {
    const { data: row, error: fetchError } = await supabase
      .from('journal')
      .select('data')
      .eq('id', 'main')
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!row || !row.data || !row.data.groups) {
      throw new Error("Journal ma'lumoti topilmadi");
    }

    const journalData = row.data;
    const targetPhone = normalizePhone(formData.student_phone);

    let foundStudent = null;

    for (const group of journalData.groups) {
      for (const student of group.students) {
        if (student.studentPhone && normalizePhone(student.studentPhone) === targetPhone) {
          foundStudent = student;
          break;
        }
      }
      if (foundStudent) break;
    }

    if (foundStudent) {
      foundStudent.fullName = formData.full_name;
      foundStudent.parentName = formData.parent_name;
      foundStudent.studentPhone = formData.student_phone;
      foundStudent.parentPhone = formData.parent_phone;
      foundStudent.school = formData.school;
      foundStudent.grade = formData.grade;
      foundStudent.telegramChatId = chatId;
    } else {
      let placed = false;
      for (const group of journalData.groups) {
        const emptySlot = group.students.find((s) => !s.fullName);
        if (emptySlot) {
          emptySlot.fullName = formData.full_name;
          emptySlot.parentName = formData.parent_name;
          emptySlot.studentPhone = formData.student_phone;
          emptySlot.parentPhone = formData.parent_phone;
          emptySlot.school = formData.school;
          emptySlot.grade = formData.grade;
          emptySlot.telegramChatId = chatId;
          placed = true;
          break;
        }
      }
      if (!placed) {
        bot.sendMessage(
          chatId,
          "⚠️ Hozircha barcha guruhlarda bo'sh joy yo'q. Iltimos, administratorga (Doston ustozga) murojaat qiling."
        );
        return;
      }
    }

    const { error: updateError } = await supabase
      .from('journal')
      .update({ data: journalData, updated_at: new Date().toISOString() })
      .eq('id', 'main');

    if (updateError) throw updateError;

    bot.sendMessage(
      chatId,
      "🎉 Ro'yxatdan muvaffaqiyatli o'tdingiz!\n\nEndi farzandingizning davomati va baholari haqida shu bot orqali xabar olib turasiz."
    );
  } catch (err) {
    console.error('Journal saqlashda xatolik:', err.message);
    bot.sendMessage(
      chatId,
      "⚠️ Ma'lumotlarni saqlashda xatolik yuz berdi. Iltimos, /start bosib qaytadan urinib ko'ring yoki administratorga murojaat qiling."
    );
  }
}

console.log('Ota-onalar boti ishga tushdi...');
