// Servidor HTTP + WebSocket mínimo, só com sockets POSIX.
//
// Feito para poucos clientes (o celular do operador, talvez mais um ou dois) e mensagens de texto
// pequenas. Uma thread aceita conexões; cada conexão tem a sua thread. Os eventos saem por uma
// função (chamada de threads de trabalho; quem recebe precisa ser thread-safe).
#pragma once

#include <atomic>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>

namespace palavras {

class WsServer {
public:
  using EventFn = std::function<void(const std::string& json)>;

  explicit WsServer(EventFn onEvent);
  ~WsServer();

  WsServer(const WsServer&) = delete;
  WsServer& operator=(const WsServer&) = delete;

  /** Abre a porta e começa a aceitar. Devolve "" se deu certo, ou a mensagem de erro. */
  std::string start(int port, const std::string& rootDir);
  void stop();
  bool send(int connId, const std::string& text);
  void closeConn(int connId);
  /** Texto servido em GET /diag. */
  void setDiag(const std::string& text);
  /** {"rssKb","hwmKb","vszKb","threads","fds","conns","ws"} do processo. */
  std::string memStats();

  static std::string addresses();
  static std::string diag(const std::string& path);

  struct State;  // compartilhado com as threads; vive enquanto alguma delas viver

private:
  std::shared_ptr<State> state_;
};

}  // namespace palavras
