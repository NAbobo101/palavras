#include "HostServer.h"

using namespace com::amazon::kepler::turbomodule;

namespace HostServerTurboModule {

HostServer::HostServer() : slot_(std::make_shared<ListenerSlot>()) {
  std::weak_ptr<ListenerSlot> weak = slot_;
  server_ = std::make_unique<palavras::WsServer>([weak](const std::string& json) {
    auto slot = weak.lock();
    if (!slot) return;
    std::shared_ptr<Callback> cb;
    {
      std::lock_guard<std::mutex> lk(slot->mu);
      cb = slot->cb;
    }
    // invoke pode ser chamado de qualquer thread (Callback.h); o resultado não interessa.
    if (cb) cb->invoke(json);
  });
}

HostServer::~HostServer() noexcept {
  try {
    // Threads de conexão podem viver um pouco mais: que não chamem o JS que está acabando.
    {
      std::lock_guard<std::mutex> lk(slot_->mu);
      slot_->cb.reset();
    }
    server_->stop();
  } catch (...) {
  }
}

double HostServer::getMajorVersion() { return 0; }
double HostServer::getMinorVersion() { return 1; }
double HostServer::getPatchVersion() { return 0; }

void HostServer::setListener(Callback callback) {
  auto cb = std::make_shared<Callback>(std::move(callback));
  std::lock_guard<std::mutex> lk(slot_->mu);
  slot_->cb = std::move(cb);
}

std::string HostServer::start(double port, std::string rootDir) {
  return server_->start(static_cast<int>(port), rootDir);
}

void HostServer::stop() { server_->stop(); }

bool HostServer::send(double connId, std::string text) {
  return server_->send(static_cast<int>(connId), text);
}

void HostServer::closeConn(double connId) { server_->closeConn(static_cast<int>(connId)); }

std::string HostServer::getAddresses() { return palavras::WsServer::addresses(); }

void HostServer::setDiag(std::string text) { server_->setDiag(text); }

std::string HostServer::memStats() { return server_->memStats(); }

std::string HostServer::diag(std::string path) { return palavras::WsServer::diag(path); }

} // namespace HostServerTurboModule
