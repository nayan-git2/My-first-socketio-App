import express from "express";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Server } from "socket.io";

import sqlite3 from "sqlite3";
import { open } from "sqlite";

// open the database file
const db = await open({
  filename: "chat.db",
  driver: sqlite3.Database,
});

// create our 'messages' table (you can ignore the 'client_offset' column for now)
await db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_offset TEXT UNIQUE,
      content TEXT
  );
`);

const app = express();
const server = createServer(app);
const io = new Server(server);

const __dirname = dirname(fileURLToPath(import.meta.url));

app.get("/", (req, res) => {
  res.sendFile(join(__dirname, "index.html"));
});

io.on("connection", async (socket) => {
  socket.on("chat message", async (msg, clientOffset, acknowledge) => {
    let result;
    try {
      result = await db.run(
        "INSERT OR IGNORE INTO messages (client_offset, content) VALUES (?, ?)",
        [clientOffset, msg],
      );
    } catch (error) {
      console.error("Failed to save chat message:", error);
      return;
    }

    if (result.changes === 0) {
      if (typeof acknowledge === "function") acknowledge();
      return;
    }

    io.emit("chat message", msg, result.lastID);
    if (typeof acknowledge === "function") acknowledge();
  });

  if (!socket.recovered) {
    // if the connection state recovery was not successful
    try {
      const messages = await db.all(
        "SELECT id, content FROM messages WHERE id > ?",
        [socket.handshake.auth.serverOffset || 0],
      );
      for (const message of messages) {
        socket.emit("chat message", message.content, message.id);
      }
    } catch (error) {
      console.error("Failed to load chat history:", error);
    }
  }
});

server.listen(3000, () => {
  console.log("server running at http://localhost:3000");
});
