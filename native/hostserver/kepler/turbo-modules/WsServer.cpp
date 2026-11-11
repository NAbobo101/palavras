#include "WsServer.h"

#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <sstream>
#include <vector>

namespace palavras {
namespace {

constexpr size_t kMaxHeader = 16 * 1024;
constexpr uint64_t kMaxMessage = 256 * 1024;
constexpr size_t kMaxFile = 8 * 1024 * 1024;
constexpr int kPingSeconds = 15;
constexpr int kHeaderTimeoutSeconds = 10;
// Sem nenhum quadro (nem o pong do ping de 15 s) por esse tempo: o celular sumiu.
constexpr int kIdleSeconds = 40;
// Quanto um envio pelo WebSocket pode esperar o buffer do socket. Ele roda no thread do JS:
// esperar sem limite congelaria o app inteiro por causa de um celular que parou de ler.
constexpr int kSendWaitMs = 250;
// Envio de arquivo (thread da conexão): desiste de cliente parado.
constexpr int kHttpSendTimeoutSeconds = 10;
// Uma thread por conexão num processo de 32 bits: limite bem acima do uso (1 a 3 celulares).
constexpr size_t kMaxConns = 32;

// ---------------------------------------------------------------- SHA-1 e base64 (handshake)

inline uint32_t rol(uint32_t v, int b) { return (v << b) | (v >> (32 - b)); }

std::string sha1(const std::string& msg) {
  uint32_t h[5] = {0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0};
  std::string m = msg;
  const uint64_t bitLen = static_cast<uint64_t>(msg.size()) * 8;
  m.push_back(static_cast<char>(0x80));
  while (m.size() % 64 != 56) m.push_back('\0');
  for (int i = 7; i >= 0; --i) m.push_back(static_cast<char>((bitLen >> (i * 8)) & 0xff));
  for (size_t off = 0; off < m.size(); off += 64) {
    uint32_t w[80];
    for (int i = 0; i < 16; ++i) {
      const auto* p = reinterpret_cast<const uint8_t*>(m.data() + off + 4 * i);
      w[i] = (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | (uint32_t(p[2]) << 8) | uint32_t(p[3]);
    }
    for (int i = 16; i < 80; ++i) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
    for (int i = 0; i < 80; ++i) {
      uint32_t f, k;
      if (i < 20) {
        f = (b & c) | ((~b) & d);
        k = 0x5A827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ED9EBA1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8F1BBCDC;
      } else {
        f = b ^ c ^ d;
        k = 0xCA62C1D6;
      }
      const uint32_t t = rol(a, 5) + f + e + k + w[i];
      e = d;
      d = c;
      c = rol(b, 30);
      b = a;
      a = t;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
  }
  std::string out;
  for (uint32_t v : h)
    for (int i = 3; i >= 0; --i) out.push_back(static_cast<char>((v >> (i * 8)) & 0xff));
  return out;
}

std::string base64(const std::string& in) {
  static const char* t = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  size_t i = 0;
  auto at = [&](size_t k) { return static_cast<uint32_t>(static_cast<uint8_t>(in[k])); };
  for (; i + 2 < in.size(); i += 3) {
    const uint32_t n = (at(i) << 16) | (at(i + 1) << 8) | at(i + 2);
    out += t[(n >> 18) & 63];
    out += t[(n >> 12) & 63];
    out += t[(n >> 6) & 63];
    out += t[n & 63];
  }
  if (i + 1 == in.size()) {
    const uint32_t n = at(i) << 16;
    out += t[(n >> 18) & 63];
    out += t[(n >> 12) & 63];
    out += "==";
  } else if (i + 2 == in.size()) {
    const uint32_t n = (at(i) << 16) | (at(i + 1) << 8);
    out += t[(n >> 18) & 63];
    out += t[(n >> 12) & 63];
    out += t[(n >> 6) & 63];
    out += '=';
  }
  return out;
}

// ---------------------------------------------------------------- utilidades

std::string jsonStr(const std::string& s) {
  std::string o = "\"";
  for (unsigned char c : s) {
    switch (c) {
      case '"': o += "\\\""; break;
      case '\\': o += "\\\\"; break;
      case '\n': o += "\\n"; break;
      case '\r': o += "\\r"; break;
      case '\t': o += "\\t"; break;
      default:
        if (c < 0x20) {
          char b[8];
          snprintf(b, sizeof b, "\\u%04x", c);
          o += b;
        } else {
          o += static_cast<char>(c);
        }
    }
  }
  return o + "\"";
}

std::string lower(std::string s) {
  std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return std::tolower(c); });
  return s;
}

std::string trim(const std::string& s) {
  const auto a = s.find_first_not_of(" \t\r\n");
  if (a == std::string::npos) return "";
  const auto b = s.find_last_not_of(" \t\r\n");
  return s.substr(a, b - a + 1);
}

std::string errnoMsg(const char* what) { return std::string(what) + ": " + std::strerror(errno); }

// MSG_NOSIGNAL: sem ele, escrever num socket fechado manda SIGPIPE e derruba o app.
bool writeAll(int fd, const char* p, size_t n) {
  while (n > 0) {
    const ssize_t w = ::send(fd, p, n, MSG_NOSIGNAL);
    if (w < 0) {
      if (errno == EINTR) continue;
      return false;
    }
    p += w;
    n -= static_cast<size_t>(w);
  }
  return true;
}

// Como writeAll, mas nunca espera mais que kSendWaitMs no total pelo buffer do socket.
bool writeAllBounded(int fd, const char* p, size_t n) {
  const auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(kSendWaitMs);
  while (n > 0) {
    const ssize_t w = ::send(fd, p, n, MSG_NOSIGNAL | MSG_DONTWAIT);
    if (w >= 0) {
      p += w;
      n -= static_cast<size_t>(w);
      continue;
    }
    if (errno == EINTR) continue;
    if (errno != EAGAIN && errno != EWOULDBLOCK) return false;
    const auto left = std::chrono::duration_cast<std::chrono::milliseconds>(deadline - std::chrono::steady_clock::now()).count();
    if (left <= 0) return false;
    pollfd pf{fd, POLLOUT, 0};
    if (::poll(&pf, 1, static_cast<int>(left)) < 0 && errno != EINTR) return false;
  }
  return true;
}

const char* mimeFor(const std::string& path) {
  const auto dot = path.rfind('.');
  const std::string ext = dot == std::string::npos ? "" : lower(path.substr(dot + 1));
  if (ext == "html" || ext == "htm") return "text/html; charset=utf-8";
  if (ext == "js" || ext == "mjs") return "text/javascript; charset=utf-8";
  if (ext == "css") return "text/css; charset=utf-8";
  if (ext == "json") return "application/json; charset=utf-8";
  if (ext == "svg") return "image/svg+xml";
  if (ext == "png") return "image/png";
  if (ext == "jpg" || ext == "jpeg") return "image/jpeg";
  if (ext == "ico") return "image/x-icon";
  if (ext == "webp") return "image/webp";
  if (ext == "woff2") return "font/woff2";
  if (ext == "mp3") return "audio/mpeg";
  if (ext == "wav") return "audio/wav";
  if (ext == "webmanifest") return "application/manifest+json";
  return "text/plain; charset=utf-8";
}

bool readFile(const std::string& path, std::string& out) {
  struct stat st {};
  if (::stat(path.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return false;
  if (static_cast<size_t>(st.st_size) > kMaxFile) return false;
  std::ifstream f(path, std::ios::binary);
  if (!f) return false;
  out.assign(std::istreambuf_iterator<char>(f), std::istreambuf_iterator<char>());
  return true;
}

// Servida quando a raiz não tem index.html (pacote montado sem a página do celular).
const char* kMissingPage = R"HTML(<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Palavras</title></head>
<body style="font:18px sans-serif;padding:16px;background:#111;color:#eee">
<p>A TV está no ar, mas a página do controle não veio no pacote do app.</p></body></html>)HTML";

struct Conn {
  int id = 0;
  int fd = -1;
  std::string addr;
  std::mutex wmu;  // escrita no socket e o fechamento
  std::atomic<bool> isWs{false};
  bool closed = false;  // protegido por wmu
};

// Leitura com o que sobrou depois dos cabeçalhos.
struct Reader {
  int fd;
  std::string pending;
  bool read(void* out, size_t n) {
    char* p = static_cast<char*>(out);
    const size_t take = std::min(n, pending.size());
    if (take > 0) {
      std::memcpy(p, pending.data(), take);
      pending.erase(0, take);
      p += take;
      n -= take;
    }
    while (n > 0) {
      const ssize_t r = ::recv(fd, p, n, 0);
      if (r == 0) return false;
      if (r < 0) {
        if (errno == EINTR) continue;
        return false;
      }
      p += r;
      n -= static_cast<size_t>(r);
    }
    return true;
  }
};

bool sendFrame(Conn& c, uint8_t op, const std::string& payload) {
  std::string h;
  h.push_back(static_cast<char>(0x80 | op));
  const uint64_t n = payload.size();
  if (n < 126) {
    h.push_back(static_cast<char>(n));
  } else if (n <= 0xffff) {
    h.push_back(static_cast<char>(126));
    h.push_back(static_cast<char>((n >> 8) & 0xff));
    h.push_back(static_cast<char>(n & 0xff));
  } else {
    h.push_back(static_cast<char>(127));
    for (int i = 7; i >= 0; --i) h.push_back(static_cast<char>((n >> (i * 8)) & 0xff));
  }
  h += payload;  // um send só: menos chance de quadro pela metade
  std::lock_guard<std::mutex> lk(c.wmu);
  if (c.closed) return false;
  return writeAllBounded(c.fd, h.data(), h.size());
}

// Acorda a thread da conexão; quem fecha o fd é só ela.
void shutdownConn(Conn& c) {
  std::lock_guard<std::mutex> lk(c.wmu);
  if (!c.closed) ::shutdown(c.fd, SHUT_RDWR);
}

void setRecvTimeout(int fd, int seconds) {
  timeval tv{};
  tv.tv_sec = seconds;
  ::setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
}

void setSendTimeout(int fd, int seconds) {
  timeval tv{};
  tv.tv_sec = seconds;
  ::setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof tv);
}

}  // namespace

// ---------------------------------------------------------------- estado compartilhado

struct WsServer::State {
  EventFn onEvent;
  std::string root;
  std::mutex diagMu;
  std::string diagText;
  int listenFd = -1;
  std::atomic<bool> running{false};
  std::mutex mu;  // conns, nextId
  std::map<int, std::shared_ptr<Conn>> conns;
  int nextId = 1;
  std::thread acceptThread;
  std::thread pingThread;
  std::mutex pingMu;
  std::condition_variable pingCv;

  void emit(const std::string& json) {
    if (!onEvent) return;
    try {
      onEvent(json);
    } catch (...) {
    }
  }

  std::shared_ptr<Conn> find(int id) {
    std::lock_guard<std::mutex> lk(mu);
    auto it = conns.find(id);
    return it == conns.end() ? nullptr : it->second;
  }
};

namespace {

// Memória e recursos do processo (para os testes longos): /proc/self/status e /proc/self/fd.
std::string memJson(WsServer::State& st) {
  long rss = -1, hwm = -1, vsz = -1, threads = -1;
  std::ifstream f("/proc/self/status");
  std::string line;
  while (std::getline(f, line)) {
    auto num = [&](const char* key, long& out) {
      const size_t n = std::strlen(key);
      if (line.compare(0, n, key) == 0) out = std::strtol(line.c_str() + n, nullptr, 10);
    };
    num("VmRSS:", rss);
    num("VmHWM:", hwm);
    num("VmSize:", vsz);
    num("Threads:", threads);
  }
  int fds = 0;
  if (DIR* d = ::opendir("/proc/self/fd")) {
    while (dirent* e = ::readdir(d))
      if (e->d_name[0] != '.') ++fds;
    ::closedir(d);
  }
  int total = 0, ws = 0;
  {
    std::lock_guard<std::mutex> lk(st.mu);
    for (auto& kv : st.conns) {
      ++total;
      if (kv.second->isWs) ++ws;
    }
  }
  std::ostringstream o;
  o << "{\"rssKb\":" << rss << ",\"hwmKb\":" << hwm << ",\"vszKb\":" << vsz << ",\"threads\":" << threads
    << ",\"fds\":" << fds << ",\"conns\":" << total << ",\"ws\":" << ws << "}";
  return o.str();
}

void sendHttp(Conn& c, int status, const char* reason, const char* type, const std::string& body,
              bool headOnly) {
  std::ostringstream h;
  h << "HTTP/1.1 " << status << ' ' << reason << "\r\n"
    << "Content-Type: " << type << "\r\n"
    << "Content-Length: " << body.size() << "\r\n"
    << "Cache-Control: no-store\r\n"
    << "Connection: close\r\n\r\n";
  const std::string head = h.str();
  std::lock_guard<std::mutex> lk(c.wmu);
  if (c.closed) return;
  if (writeAll(c.fd, head.data(), head.size()) && !headOnly) writeAll(c.fd, body.data(), body.size());
}

int serveHttp(const std::shared_ptr<WsServer::State>& st, Conn& c, const std::string& method,
              const std::string& target) {
  const bool head = method == "HEAD";
  if (method != "GET" && !head) {
    sendHttp(c, 405, "Method Not Allowed", "text/plain", "405\n", false);
    return 405;
  }
  std::string path = target.substr(0, target.find('?'));
  if (path == "/status") {
    std::ostringstream b;
    b << "{\"mem\":" << memJson(*st) << ",\"root\":" << jsonStr(st->root) << "}\n";
    sendHttp(c, 200, "OK", "application/json", b.str(), head);
    return 200;
  }
  if (path == "/diag") {
    std::string text;
    {
      std::lock_guard<std::mutex> lk(st->diagMu);
      text = st->diagText;
    }
    sendHttp(c, 200, "OK", "text/plain; charset=utf-8", text, head);
    return 200;
  }
  if (path.find("..") != std::string::npos) {
    sendHttp(c, 400, "Bad Request", "text/plain", "400\n", head);
    return 400;
  }
  if (path == "/") path = "/index.html";
  std::string body;
  if (!st->root.empty() && readFile(st->root + path, body)) {
    sendHttp(c, 200, "OK", mimeFor(path), body, head);
    return 200;
  }
  if (path == "/index.html") {
    sendHttp(c, 200, "OK", "text/html; charset=utf-8", kMissingPage, head);
    return 200;
  }
  sendHttp(c, 404, "Not Found", "text/plain", "404\n", head);
  return 404;
}

void wsLoop(const std::shared_ptr<WsServer::State>& st, Conn& c, Reader& r) {
  std::string msg;
  bool inText = false;
  while (st->running) {
    uint8_t h[2];
    if (!r.read(h, 2)) break;
    const bool fin = h[0] & 0x80;
    const int op = h[0] & 0x0f;
    const bool masked = h[1] & 0x80;
    uint64_t len = h[1] & 0x7f;
    if (len == 126) {
      uint8_t e[2];
      if (!r.read(e, 2)) break;
      len = (uint64_t(e[0]) << 8) | e[1];
    } else if (len == 127) {
      uint8_t e[8];
      if (!r.read(e, 8)) break;
      len = 0;
      for (uint8_t b : e) len = (len << 8) | b;
    }
    if (len > kMaxMessage) break;
    uint8_t mask[4] = {0, 0, 0, 0};
    if (masked && !r.read(mask, 4)) break;
    std::string pl(static_cast<size_t>(len), '\0');
    if (len > 0 && !r.read(&pl[0], pl.size())) break;
    if (masked)
      for (size_t i = 0; i < pl.size(); ++i) pl[i] = static_cast<char>(pl[i] ^ mask[i & 3]);

    if (op == 0x8) {  // close
      sendFrame(c, 0x8, pl.substr(0, 2));
      break;
    }
    if (op == 0x9) {  // ping
      sendFrame(c, 0xA, pl);
      continue;
    }
    if (op == 0xA) continue;  // pong
    if (op == 0x1) {
      msg = pl;
      inText = true;
    } else if (op == 0x0) {
      if (!inText) continue;  // continuação de binário: ignora
      msg += pl;
      if (msg.size() > kMaxMessage) break;
    } else if (op == 0x2) {
      inText = false;  // binário: não usamos
      continue;
    } else {
      break;  // opcode desconhecido
    }
    if (fin && inText) {
      st->emit("{\"type\":\"msg\",\"id\":" + std::to_string(c.id) + ",\"data\":" + jsonStr(msg) + "}");
      msg.clear();
      inText = false;
    }
  }
}

void serveConn(const std::shared_ptr<WsServer::State>& st, const std::shared_ptr<Conn>& c) {
  Reader r{c->fd, {}};
  setRecvTimeout(c->fd, kHeaderTimeoutSeconds);

  std::string buf;
  size_t end = std::string::npos;
  char tmp[2048];
  while (end == std::string::npos && buf.size() < kMaxHeader) {
    const ssize_t n = ::recv(c->fd, tmp, sizeof tmp, 0);
    if (n <= 0) {
      if (n < 0 && errno == EINTR) continue;
      break;
    }
    buf.append(tmp, static_cast<size_t>(n));
    end = buf.find("\r\n\r\n");
  }

  if (end != std::string::npos) {
    r.pending = buf.substr(end + 4);
    std::istringstream ss(buf.substr(0, end));
    std::string line, method, target, version;
    std::getline(ss, line);
    std::istringstream(trim(line)) >> method >> target >> version;
    std::map<std::string, std::string> hdr;
    while (std::getline(ss, line)) {
      const auto colon = line.find(':');
      if (colon == std::string::npos) continue;
      hdr[lower(trim(line.substr(0, colon)))] = trim(line.substr(colon + 1));
    }
    const bool upgrade = lower(hdr["upgrade"]).find("websocket") != std::string::npos &&
                         !hdr["sec-websocket-key"].empty();
    if (upgrade && method == "GET") {
      const std::string accept =
          base64(sha1(hdr["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
      const std::string resp =
          "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
          "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
      bool ok;
      {
        std::lock_guard<std::mutex> lk(c->wmu);
        ok = writeAll(c->fd, resp.data(), resp.size());
      }
      if (ok) {
        // A conexão de jogo fica minutos sem comando, mas o navegador responde o ping de 15 s
        // sozinho: 40 s sem nada quer dizer celular sumido (tela travada, fora do Wi-Fi).
        setRecvTimeout(c->fd, kIdleSeconds);
        c->isWs = true;
        st->emit("{\"type\":\"open\",\"id\":" + std::to_string(c->id) + ",\"path\":" + jsonStr(target) +
                 ",\"addr\":" + jsonStr(c->addr) + "}");
        wsLoop(st, *c, r);
        st->emit("{\"type\":\"close\",\"id\":" + std::to_string(c->id) + "}");
      }
    } else {
      const int status = serveHttp(st, *c, method, target);
      st->emit("{\"type\":\"http\",\"path\":" + jsonStr(target) + ",\"status\":" + std::to_string(status) +
               ",\"addr\":" + jsonStr(c->addr) + "}");
    }
  }
}

// Exceção numa thread solta (bad_alloc, por exemplo) chamaria std::terminate e derrubaria o app.
void handleConn(std::shared_ptr<WsServer::State> st, std::shared_ptr<Conn> c) {
  try {
    serveConn(st, c);
  } catch (...) {
  }
  {
    std::lock_guard<std::mutex> lk(c->wmu);
    c->closed = true;
    ::close(c->fd);
  }
  std::lock_guard<std::mutex> lk(st->mu);
  st->conns.erase(c->id);
}

void acceptLoop(std::shared_ptr<WsServer::State> st) {
  auto lastRefusal = std::chrono::steady_clock::time_point{};
  while (st->running) {
    sockaddr_in a{};
    socklen_t len = sizeof a;
    const int fd = ::accept4(st->listenFd, reinterpret_cast<sockaddr*>(&a), &len, SOCK_CLOEXEC);
    if (fd < 0) {
      if (errno == EINTR) continue;
      if (!st->running) break;
      st->emit("{\"type\":\"error\",\"msg\":" + jsonStr(errnoMsg("accept")) + "}");
      std::this_thread::sleep_for(std::chrono::milliseconds(200));
      continue;
    }
    try {
      size_t open;
      {
        std::lock_guard<std::mutex> lk(st->mu);
        open = st->conns.size();
      }
      if (open >= kMaxConns) {
        ::close(fd);
        const auto t = std::chrono::steady_clock::now();
        if (t - lastRefusal > std::chrono::seconds(10)) {
          lastRefusal = t;
          st->emit("{\"type\":\"error\",\"msg\":\"conexões demais abertas; recusando novas\"}");
        }
        continue;
      }
      int one = 1;
      ::setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
      ::setsockopt(fd, SOL_SOCKET, SO_KEEPALIVE, &one, sizeof one);
      setSendTimeout(fd, kHttpSendTimeoutSeconds);
      auto c = std::make_shared<Conn>();
      c->fd = fd;
      char ip[INET_ADDRSTRLEN] = {0};
      ::inet_ntop(AF_INET, &a.sin_addr, ip, sizeof ip);
      c->addr = ip;
      {
        std::lock_guard<std::mutex> lk(st->mu);
        c->id = st->nextId++;
        st->conns[c->id] = c;
      }
      try {
        std::thread(handleConn, st, c).detach();
      } catch (...) {
        // Sem thread (memória ou limite do sistema): desiste desta conexão, o app continua.
        ::close(fd);
        std::lock_guard<std::mutex> lk(st->mu);
        st->conns.erase(c->id);
      }
    } catch (...) {
    }
  }
}

// Ping periódico: descobre conexões mortas (celular que saiu do Wi-Fi) e mantém NATs acordados.
void pingLoop(std::shared_ptr<WsServer::State> st) {
  std::unique_lock<std::mutex> lk(st->pingMu);
  while (st->running) {
    st->pingCv.wait_for(lk, std::chrono::seconds(kPingSeconds));
    if (!st->running) break;
    std::vector<std::shared_ptr<Conn>> list;
    {
      std::lock_guard<std::mutex> g(st->mu);
      for (auto& kv : st->conns)
        if (kv.second->isWs) list.push_back(kv.second);
    }
    for (auto& c : list) {
      try {
        if (!sendFrame(*c, 0x9, "")) shutdownConn(*c);
      } catch (...) {
      }
    }
  }
}

}  // namespace

// ---------------------------------------------------------------- API pública

WsServer::WsServer(EventFn onEvent) : state_(std::make_shared<State>()) {
  state_->onEvent = std::move(onEvent);
}

WsServer::~WsServer() { stop(); }

std::string WsServer::start(int port, const std::string& rootDir) {
  auto st = state_;
  if (st->running) return "";
  const int fd = ::socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (fd < 0) return errnoMsg("socket");
  int one = 1;
  ::setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  sockaddr_in a{};
  a.sin_family = AF_INET;
  a.sin_addr.s_addr = htonl(INADDR_ANY);
  a.sin_port = htons(static_cast<uint16_t>(port));
  if (::bind(fd, reinterpret_cast<sockaddr*>(&a), sizeof a) != 0) {
    const std::string e = errnoMsg("bind");
    ::close(fd);
    return e;
  }
  if (::listen(fd, 16) != 0) {
    const std::string e = errnoMsg("listen");
    ::close(fd);
    return e;
  }
  st->root = rootDir;
  st->listenFd = fd;
  st->running = true;
  st->acceptThread = std::thread(acceptLoop, st);
  st->pingThread = std::thread(pingLoop, st);
  return "";
}

void WsServer::stop() {
  auto st = state_;
  if (!st->running.exchange(false)) return;
  ::shutdown(st->listenFd, SHUT_RDWR);
  ::close(st->listenFd);
  st->listenFd = -1;
  st->pingCv.notify_all();
  if (st->acceptThread.joinable()) st->acceptThread.join();
  if (st->pingThread.joinable()) st->pingThread.join();
  std::vector<std::shared_ptr<Conn>> list;
  {
    std::lock_guard<std::mutex> lk(st->mu);
    for (auto& kv : st->conns) list.push_back(kv.second);
  }
  for (auto& c : list) shutdownConn(*c);
}

bool WsServer::send(int connId, const std::string& text) {
  auto c = state_->find(connId);
  if (!c || !c->isWs) return false;
  if (sendFrame(*c, 0x1, text)) return true;
  // Buffer cheio por kSendWaitMs (celular parou de ler) ou socket morto: derruba. O celular
  // reconecta e recebe o estado inteiro de novo.
  shutdownConn(*c);
  state_->emit("{\"type\":\"error\",\"msg\":\"#" + std::to_string(connId) + " não recebe; desconectado\"}");
  return false;
}

void WsServer::closeConn(int connId) {
  auto c = state_->find(connId);
  if (!c) return;
  if (c->isWs) sendFrame(*c, 0x8, std::string("\x03\xe8", 2));  // 1000 = normal
  shutdownConn(*c);
}

std::string WsServer::memStats() { return memJson(*state_); }

void WsServer::setDiag(const std::string& text) {
  std::lock_guard<std::mutex> lk(state_->diagMu);
  state_->diagText = text;
}

std::string WsServer::addresses() {
  ifaddrs* list = nullptr;
  if (::getifaddrs(&list) != 0) return "";
  std::string out;
  for (ifaddrs* i = list; i; i = i->ifa_next) {
    if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET) continue;
    if ((i->ifa_flags & IFF_LOOPBACK) || !(i->ifa_flags & IFF_UP)) continue;
    char ip[INET_ADDRSTRLEN] = {0};
    ::inet_ntop(AF_INET, &reinterpret_cast<sockaddr_in*>(i->ifa_addr)->sin_addr, ip, sizeof ip);
    if (!out.empty()) out += ',';
    out += std::string(i->ifa_name) + '=' + ip;
  }
  ::freeifaddrs(list);
  return out;
}

std::string WsServer::diag(const std::string& path) {
  std::string out;
  char cwd[512] = {0};
  out += "cwd=" + std::string(::getcwd(cwd, sizeof cwd) ? cwd : "?");
  out += " uid=" + std::to_string(::getuid());
  out += " | " + path + ":";
  DIR* d = ::opendir(path.c_str());
  if (!d) return out + " " + errnoMsg("opendir");
  int n = 0;
  while (dirent* e = ::readdir(d)) {
    const std::string name = e->d_name;
    if (name == "." || name == "..") continue;
    if (++n > 80) {
      out += " ...";
      break;
    }
    out += ' ' + name + (e->d_type == DT_DIR ? "/" : "");
  }
  ::closedir(d);
  return out;
}

}  // namespace palavras
