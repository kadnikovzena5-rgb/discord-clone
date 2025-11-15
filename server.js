const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);

// ✅ Важно: Настройка CORS для Render
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Middleware
app.use(express.json());
app.use(express.static(__dirname));

// База данных в памяти
const users = new Map();
const rooms = new Map();

// Инициализация комнат
const defaultRooms = [
  { id: 'general', name: '📢 Общий чат', type: 'text' },
  { id: 'voice', name: '🎤 Голосовой чат', type: 'voice' },
  { id: 'video', name: '📹 Видео комната', type: 'video' }
];

defaultRooms.forEach(room => {
  rooms.set(room.id, {
    ...room,
    users: new Set(),
    messages: []
  });
});

// WebSocket подключения
io.on('connection', (socket) => {
  console.log('🔗 Новое подключение:', socket.id);
  
  // Регистрация пользователя
  const userInfo = {
    id: crypto.randomBytes(8).toString('hex'),
    socketId: socket.id,
    username: `User_${crypto.randomBytes(4).toString('hex')}`,
    avatar: `U${Math.floor(Math.random() * 10)}`,
    status: 'online'
  };
  
  users.set(userInfo.id, userInfo);
  
  // Присоединяем к общей комнате
  socket.join('general');
  rooms.get('general').users.add(userInfo.id);
  
  // Отправляем приветственные данные
  socket.emit('welcome', {
    user: userInfo,
    rooms: Array.from(rooms.values()).map(room => ({
      id: room.id,
      name: room.name,
      type: room.type,
      userCount: room.users.size
    })),
    onlineUsers: Array.from(users.values())
  });
  
  // Уведомляем других о новом пользователе
  socket.broadcast.emit('user-joined', userInfo);
  
  // 💬 Обработка сообщений
  socket.on('send-message', (data) => {
    const message = {
      id: crypto.randomBytes(8).toString('hex'),
      user: userInfo.username,
      avatar: userInfo.avatar,
      text: data.text,
      roomId: data.roomId || 'general',
      timestamp: new Date().toLocaleTimeString()
    };
    
    // Сохраняем в комнате
    const room = rooms.get(message.roomId);
    if (room) {
      room.messages.push(message);
      // Ограничиваем историю
      if (room.messages.length > 100) {
        room.messages = room.messages.slice(-50);
      }
    }
    
    // Отправляем в комнату
    io.to(message.roomId).emit('new-message', message);
  });
  
  // 🚪 Смена комнаты
  socket.on('join-room', (roomId) => {
    if (!rooms.has(roomId)) return;
    
    // Выходим из предыдущих комнат
    Array.from(rooms.values()).forEach(room => {
      if (room.users.has(userInfo.id)) {
        socket.leave(room.id);
        room.users.delete(userInfo.id);
      }
    });
    
    // Входим в новую комнату
    socket.join(roomId);
    rooms.get(roomId).users.add(userInfo.id);
    
    // Отправляем историю комнаты
    socket.emit('room-joined', {
      room: rooms.get(roomId),
      messages: rooms.get(roomId).messages.slice(-50)
    });
    
    // Уведомляем других
    socket.broadcast.to(roomId).emit('user-joined-room', userInfo);
  });
  
  // 📞 Система звонков
  socket.on('webrtc-signal', (data) => {
    // Пересылаем сигналы в комнату
    socket.broadcast.to(userInfo.currentRoom || 'general').emit('webrtc-signal', {
      ...data,
      from: userInfo.id
    });
  });
  
  // ❌ Отключение
  socket.on('disconnect', () => {
    console.log('❌ Отключение:', userInfo.username);
    users.delete(userInfo.id);
    
    // Удаляем из всех комнат
    Array.from(rooms.values()).forEach(room => {
      room.users.delete(userInfo.id);
    });
    
    socket.broadcast.emit('user-left', userInfo);
  });
});

// 🌐 Маршруты
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/api/status', (req, res) => {
  res.json({
    status: '🟢 Online',
    users: users.size,
    rooms: Array.from(rooms.values()).map(room => ({
      name: room.name,
      users: room.users.size
    })),
    uptime: process.uptime()
  });
});

// ✅ Важно: Render использует PORT из environment variables
const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Сервер запущен на порту ${PORT}`);
  console.log(`📍 Статус: http://localhost:${PORT}/api/status`);
});