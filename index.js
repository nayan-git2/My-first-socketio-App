import express from "express";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Server } from "socket.io";

import sqlite3 from "sqlite3";
import { open } from "sqlite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const roomIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const db = await open({
  filename: process.env.DATABASE_PATH || join(__dirname, "chat.db"),
  driver: sqlite3.Database,
});

await db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    client_offset TEXT UNIQUE,
    room_id TEXT NOT NULL DEFAULT 'general',
    username TEXT NOT NULL DEFAULT 'Guest'
  );
`);

const messageColumns = await db.all("PRAGMA table_info(messages)");
if (!messageColumns.some((column) => column.name === "room_id")) {
  await db.exec(
    "ALTER TABLE messages ADD COLUMN room_id TEXT NOT NULL DEFAULT 'general'",
  );
}
if (!messageColumns.some((column) => column.name === "username")) {
  await db.exec(
    "ALTER TABLE messages ADD COLUMN username TEXT NOT NULL DEFAULT 'Guest'",
  );
}
await db.exec(
  "CREATE INDEX IF NOT EXISTS messages_room_id_id ON messages(room_id, id)",
);

const app = express();
const server = createServer(app);
const io = new Server(server, {
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000,
  },
});

const sendChatPage = (req, res) => {
  res.sendFile(join(__dirname, "index.html"));
};

app.get("/health", (req, res) => {
  res.sendStatus(200);
});
app.get("/", sendChatPage);
app.get("/room/:roomId", (req, res, next) => {
  if (!roomIdPattern.test(req.params.roomId)) {
    res.sendStatus(404);
    return;
  }
  next();
}, sendChatPage);

io.on("connection", async (socket) => {
  const { roomId } = socket.handshake.auth;
  if (typeof roomId !== "string" || !roomIdPattern.test(roomId)) {
    socket.disconnect(true);
    return;
  }

  await socket.join(roomId);
  socket.on("chat message", async (message, username, clientOffset, acknowledge) => {
    const content = typeof message === "string" ? message.trim() : "";
    const sender = typeof username === "string" ? username.trim() : "";

    if (!content) {
      if (typeof acknowledge === "function") acknowledge();
      return;
    }
    if (content.length > 2000 || sender.length < 1 || sender.length > 32) {
      socket.emit("chat error", "Names must be 1-32 characters and messages up to 2,000.");
      if (typeof acknowledge === "function") acknowledge();
      return;
    }

    let result;
    try {
      result = await db.run(
        "INSERT INTO messages (content, client_offset, room_id, username) VALUES (?, ?, ?, ?)",
        [content, clientOffset, roomId, sender],
      );
    } catch (error) {
      if (error && error.errno === 19) {
        if (typeof acknowledge === "function") acknowledge();
      } else {
        console.error("Failed to save chat message:", error);
        socket.emit("chat error", "Message could not be saved. Please try again.");
      }
      return;
    }

    io.to(roomId).emit(
      "chat message",
      content,
      sender,
      result.lastID,
    );
    if (typeof acknowledge === "function") acknowledge();
  });

  if (!socket.recovered) {
    const requestedOffset = Number(socket.handshake.auth.serverOffset);
    const serverOffset =
      Number.isSafeInteger(requestedOffset) && requestedOffset >= 0
        ? requestedOffset
        : 0;
    try {
      const messages = await db.all(
        "SELECT id, content, username FROM messages WHERE room_id = ? AND id > ? ORDER BY id",
        [roomId, serverOffset],
      );
      for (const message of messages) {
        socket.emit(
          "chat message",
          message.content,
          message.username,
          message.id,
        );
      }
    } catch (error) {
      console.error("Failed to load chat history:", error);
      socket.emit("chat error", "Chat history could not be loaded.");
    }
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, "0.0.0.0", () => {
  console.log(`server running on port ${port}`);
});
