import prisma from "../config/db.js";
import { emitToUser } from "../config/socket.js";

/**
 * Create and emit notifications for every active admin.
 * Respects security notification settings.
 */
export async function notifyAdmins({
  title,
  message,
  type = "security_alert",
  claim_id = null,
  claim_reference = null,
}) {
  const settings = await prisma.systemSettings.findFirst({
    where: { key: "singleton" },
  });

  const securityTypes = [
    "account_locked",
    "password_changed",
    "security_alert",
  ];

  if (
    securityTypes.includes(type) &&
    settings &&
    settings.sec_enable_security_notifications === false
  ) {
    return;
  }

  const admins = await prisma.user.findMany({
    where: { role: "admin", is_active: true },
    select: { id: true },
  });

  if (admins.length === 0) return;

  const notifications = await Promise.all(
    admins.map((admin) =>
      prisma.notification.create({
        data: {
          user_id: admin.id,
          title,
          message,
          type,
          claim_id,
          claim_reference,
          is_read: false,
        },
      }),
    ),
  );

  for (const notification of notifications) {
    emitToUser(notification.user_id, notification);
  }
}
