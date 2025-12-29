import { Server as HttpServer } from "http";
import { Server, Socket } from "socket.io";

let io: Server;

/**
 * Khởi tạo Socket.IO server
 * @param httpServer - Server HTTP của Node.js (được tạo từ express app)
 */
export const initSocket = (httpServer: HttpServer) => {
  io = new Server(httpServer, {
    cors: {
      // Cho phép Frontend kết nối (quan trọng)
      origin: process.env.CLIENT_URL || "http://localhost:5173",
      methods: ["GET", "POST"],
      credentials: true, // Cho phép gửi cookie/headers
    },
    // Thời gian chờ ping để giữ kết nối (tránh disconnect nhảm)
    pingTimeout: 60000,
  });

  io.on("connection", (socket: Socket) => {
    console.log(`🔌 Socket connected: ${socket.id}`);

    // --- CÁC SỰ KIỆN CƠ BẢN ---

    // 1. Join Room: User vào xem chi tiết bài hát hoặc Dashboard
    // Client gửi: socket.emit("join_room", "track_123")
    socket.on("join_room", (room: string) => {
      socket.join(room);
      console.log(`User ${socket.id} joined room: ${room}`);
    });

    // 2. Leave Room
    socket.on("leave_room", (room: string) => {
      socket.leave(room);
      console.log(`User ${socket.id} left room: ${room}`);
    });

    // 3. User đang nghe nhạc (Realtime Listeners Count)
    socket.on("listening_track", (trackId: string) => {
      const roomName = `track:${trackId}`;
      socket.join(roomName);

      // Đếm số người trong room và báo lại cho mọi người
      const count = io.sockets.adapter.rooms.get(roomName)?.size || 0;
      io.to(roomName).emit("listeners_count", count);
    });

    // --- XỬ LÝ NGẮT KẾT NỐI ---
    socket.on("disconnect", () => {
      console.log(`❌ Socket disconnected: ${socket.id}`);
      // Có thể thêm logic: Nếu user đang nghe nhạc mà thoát -> giảm view realtime
    });
  });

  return io;
};

/**
 * Hàm lấy instance IO để dùng trong Controller/Service
 * Ví dụ: Khi upload nhạc xong thì bắn thông báo
 */
export const getIO = () => {
  if (!io) {
    throw new Error("Socket.io not initialized! Call initSocket first.");
  }
  return io;
};
