import nodemailer from 'nodemailer';

// Создаем транспортер для отправки email
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.jino.ru",
  port: 587,
  secure: false, // STARTTLS
  auth: {
    user: process.env.SMTP_USER, // help@chesson.me
    pass: process.env.SMTP_PASS,
  },
  requireTLS: true,
});

/**
 * Отправляет email с подтверждением регистрации
 */
export async function sendVerificationEmail(
  email: string,
  login: string,
  verificationToken: string
): Promise<void> {
  const verificationUrl = `https://chesson.me/verify-email?token=${verificationToken}`;

  const mailOptions = {
    from: `"Chesson" <${process.env.SMTP_USER}>`,
    to: email,
    subject: 'Confirm your Chesson account registration',
    text: `
      Welcome to Chesson!
      
      Hi, ${login}!
      
      Thanks for signing up for Chesson. To complete your registration, please confirm your email address using the link below:
      
      ${verificationUrl}
      
      If you did not sign up for Chesson, you can safely ignore this email.
      
      © ${new Date().getFullYear()} Chesson. All rights reserved.
    `
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log(`Verification email sent to ${email}`);
  } catch (error) {
    console.error('Error sending verification email:', error);
    throw new Error('Failed to send verification email');
  }
}

/**
 * Отправляет email с токеном для восстановления пароля
 */
export async function sendPasswordResetEmail(
  email: string,
  login: string,
  resetToken: string
): Promise<void> {
  const resetUrl = `${process.env.FRONTEND_URL || 'http://localhost:3000'}/reset-password?token=${resetToken}`;

  const mailOptions = {
    from: `"Chesson" <${process.env.SMTP_USER}>`,
    to: email,
    subject: 'Chesson password reset',
    text: `
      Password reset
      
      Hi, ${login}!
      
      You requested a password reset for your Chesson account.
      
      Use this link to reset your password:
      
      ${resetUrl}
      
      Important: This link is valid for 1 hour. If you did not request a password reset, please ignore this email.
      
      © ${new Date().getFullYear()} Chesson. All rights reserved.
    `
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log(`Password reset email sent to ${email}`);
  } catch (error) {
    console.error('Error sending password reset email:', error);
    throw new Error('Failed to send password reset email');
  }
}

/**
 * Отправляет тестовое сообщение на указанный email
 * и логирует ВСЮ важную информацию от SMTP
 */
export async function sendTestEmail(email: string): Promise<void> {
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";

  console.log("📨 sendTestEmail called");
  console.log("➡️ to:", email);
  console.log("➡️ from:", process.env.SMTP_USER);
  console.log("➡️ smtp host:", process.env.SMTP_HOST || "smtp.jino.ru");
  console.log("➡️ smtp port:", 587);
  console.log("➡️ smtp user present:", Boolean(process.env.SMTP_USER));
  console.log(
    "➡️ smtp pass length:",
    (process.env.SMTP_PASS || "").length
  );

  const mailOptions = {
    from: `"Chesson" <${process.env.SMTP_USER}>`,
    to: email,

    // 👇 ВАЖНО
    replyTo: "help@chesson.me",

    headers: {
      // Сигнал почтовикам, что это легитимные уведомления
      "List-Unsubscribe": "<mailto:help@chesson.me>",
      "X-Mailer": "Chesson Mailer",
    },

    subject: "We have an update. Check it out",
    text: `
We have an update.

Have a great game.

${frontendUrl}

© ${new Date().getFullYear()} Chesson
`,
//     html: `
// <!doctype html>
// <html lang="ru">
//   <head>
//     <meta charset="utf-8" />
//     <meta name="viewport" content="width=device-width, initial-scale=1" />
//     <title>Chesson Update</title>
//   </head>
//   <body style="margin:0;padding:0;background:#0B0F1A;color:#E5E7EB;font-family:Arial,Helvetica,sans-serif;">
//     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0B0F1A;padding:24px 0;">
//       <tr>
//         <td align="center">
//           <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);border-radius:20px;overflow:hidden;">
//             <tr>
//               <td style="padding:28px 28px 8px 28px;">
//                 <div style="font-size:12px;letter-spacing:0.2em;text-transform:uppercase;color:rgba(255,255,255,0.5);">Chesson</div>
//                 <h1 style="margin:12px 0 0 0;font-size:22px;line-height:1.3;color:#F3F4F6;">У нас обновление!</h1>
//                 <p style="margin:12px 0 0 0;font-size:15px;line-height:1.6;color:rgba(255,255,255,0.8);">
//                   Отличной игры! Мы подготовили свежие улучшения для вашего опыта.
//                 </p>
//               </td>
//             </tr>
//             <tr>
//               <td style="padding:16px 28px 28px 28px;">
//                 <a href="${frontendUrl}" style="display:inline-block;background:#4F39F6;color:#FFFFFF;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600;font-size:14px;">
//                   Открыть Chesson
//                 </a>
//                 <div style="margin-top:16px;font-size:12px;color:rgba(255,255,255,0.5);">
//                   Или перейдите по ссылке: <a href="${frontendUrl}" style="color:#9AA3B2;text-decoration:none;">${frontendUrl}</a>
//                 </div>
//               </td>
//             </tr>
//             <tr>
//               <td style="padding:16px 28px 24px 28px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;color:rgba(255,255,255,0.5);">
//                 © ${new Date().getFullYear()} Chesson. Все права защищены.
//               </td>
//             </tr>
//           </table>
//         </td>
//       </tr>
//     </table>
//   </body>
// </html>
// `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);

    console.log("✅ SMTP sendMail resolved");
    console.log("📩 messageId:", info.messageId);
    console.log("📩 accepted:", info.accepted);
    console.log("📩 rejected:", info.rejected);
    console.log("📩 response:", info.response);
    console.log("📩 envelope:", info.envelope);

    if (!info.accepted || info.accepted.length === 0) {
      console.warn("⚠️ No accepted recipients — email may not be delivered");
    }

    console.log(`🎉 Test email processing finished for ${email}`);
  } catch (error) {
    console.error("❌ Error sending test email");

    if (error instanceof Error) {
      console.error("name:", error.name);
      console.error("message:", error.message);
      // @ts-ignore
      console.error("code:", (error as any).code);
      // @ts-ignore
      console.error("response:", (error as any).response);
      // @ts-ignore
      console.error("responseCode:", (error as any).responseCode);
      // @ts-ignore
      console.error("command:", (error as any).command);
    } else {
      console.error(error);
    }

    throw new Error("Failed to send test email");
  }
}



/**
 * Проверяет подключение к SMTP серверу
 */
export async function verifyEmailConnection(): Promise<boolean> {
  try {
    await transporter.verify();
    console.log('SMTP server connection verified');
    return true;
  } catch (error) {
    console.error('SMTP server connection failed:', error);
    return false;
  }
}
