import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import prisma from "./db.js";

let io;

const getAllowedOrigins = () =>
  (process.env.FRONTEND_URL || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

export const initializeSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: getAllowedOrigins(),
      credentials: true,
      methods: ["GET", "POST"],
    },
  });

  // Authenticate every Socket.IO connection using the existing JWT.
  io.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token;
      const authorization = socket.handshake.headers?.authorization;

      const token =
        authToken ||
        (authorization?.startsWith("Bearer ")
          ? authorization.split(" ")[1]
          : null);

      if (!token) {
        return next(new Error("Authentication required"));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      if (!decoded.id || !decoded.sessionId) {
        return next(new Error("Invalid authentication session"));
      }

      const user = await prisma.user.findUnique({
        where: { id: decoded.id },
        select: {
          id: true,
          email: true,
          role: true,
          is_active: true,
          session_id: true,
        },
      });

      if (!user || !user.is_active) {
        return next(new Error("User not found or inactive"));
      }

      if (decoded.sessionId !== user.session_id) {
        return next(new Error("Session expired. Please log in again."));
      }

      socket.data.user = user;
      socket.data.sessionId = decoded.sessionId;

      next();
    } catch (error) {
      next(new Error("Not authorized"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user;

    // The room is assigned by the server, never by the client.
    socket.join(`user:${user.id}`);

    console.log(`🔌 Socket connected: ${user.email}`);

    // Revalidate the active session periodically.
    const sessionCheck = setInterval(async () => {
      try {
        const currentUser = await prisma.user.findUnique({
          where: { id: user.id },
          select: {
            is_active: true,
            session_id: true,
          },
        });

        if (
          !currentUser ||
          !currentUser.is_active ||
          currentUser.session_id !== socket.data.sessionId
        ) {
          socket.disconnect(true);
        }
      } catch (error) {
        console.error("Socket session validation failed:", error.message);
        socket.disconnect(true);
      }
    }, 60_000);

    socket.on("disconnect", (reason) => {
      clearInterval(sessionCheck);
      console.log(`🔌 Socket disconnected: ${user.email} (${reason})`);
    });
  });

  console.log("✅ Socket.IO initialized");

  return io;
};

// Access the initialized Socket.IO instance.
export const getIO = () => {
  if (!io) {
    throw new Error("Socket.IO has not been initialized");
  }

  return io;
};

// Send a notification to one user's private room.
export const emitToUser = (userId, notification) => {
  if (!io) {
    console.warn("Socket.IO is not initialized. Notification was not pushed.");
    return;
  }

  io.to(`user:${userId}`).emit("notification:new", notification);
};
