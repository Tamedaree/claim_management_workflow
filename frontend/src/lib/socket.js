import { io } from "socket.io-client";
import { getToken } from "@/lib/tokenStorage";

const SOCKET_URL = import.meta.env.VITE_API_URL
  ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, "")
  : "http://localhost:5000";

let socket = null;
let connectedToken = null;

export function getNotificationSocket() {
  const token = getToken();

  if (!token) {
    disconnectNotificationSocket();
    return null;
  }

  // Reuse the connection while the current token remains unchanged.
  if (socket && connectedToken === token) {
    return socket;
  }

  disconnectNotificationSocket();

  connectedToken = token;

  socket = io(SOCKET_URL, {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
  });

  socket.on("connect_error", (error) => {
    console.error("Notification socket connection failed:", error.message);
  });

  return socket;
}

export function disconnectNotificationSocket() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
    connectedToken = null;
  }
}
