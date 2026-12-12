import { emitToUser } from "../config/socket.js";

export async function createQueuedNotification(tx, queue, data) {
  const notification = await tx.notification.create({ data });
  queue.push(notification);
  return notification;
}

export async function createQueuedNotifications(tx, queue, dataArray) {
  const notifications = [];

  for (const data of dataArray) {
    const notification = await tx.notification.create({ data });
    queue.push(notification);
    notifications.push(notification);
  }

  return notifications;
}

export function emitQueuedNotifications(queue = []) {
  for (const notification of queue) {
    emitToUser(notification.user_id, notification);
  }
}
