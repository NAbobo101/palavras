#include "generated/HostServerSpec.h"

#include <memory>
#include <mutex>

#include "WsServer.h"

namespace HostServerTurboModule {

// Quem recebe os eventos do servidor. Fica num shared_ptr próprio porque as threads do servidor
// podem viver um pouco mais que o módulo.
struct ListenerSlot {
  std::mutex mu;
  std::shared_ptr<com::amazon::kepler::turbomodule::Callback> cb;
};

class HostServer : public HostServerSpec {
public:
  HostServer();
  ~HostServer() noexcept;

  double getMajorVersion() override;
  double getMinorVersion() override;
  double getPatchVersion() override;
  void setListener(com::amazon::kepler::turbomodule::Callback callback) override;
  std::string start(double port, std::string rootDir) override;
  void stop() override;
  bool send(double connId, std::string text) override;
  void closeConn(double connId) override;
  std::string getAddresses() override;
  void setDiag(std::string text) override;
  std::string memStats() override;
  std::string diag(std::string path) override;

private:
  std::shared_ptr<ListenerSlot> slot_;
  std::unique_ptr<palavras::WsServer> server_;
};

} // namespace HostServerTurboModule
