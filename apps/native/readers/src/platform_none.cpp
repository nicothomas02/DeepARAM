// Non-Windows builds (Linux CI): no screen, no mouse. The readers still run their rules on whatever on_live gives.
#include <chrono>
#include <thread>

#include "readers/platform.h"

namespace readers {

namespace {
class NoPlatform : public Platform {
 public:
  double now() override {
    using namespace std::chrono;
    return duration<double>(steady_clock::now().time_since_epoch()).count();
  }
  void sleep(double s) override { std::this_thread::sleep_for(std::chrono::duration<double>(s)); }
  bool game_window(GameWindow*) override { return false; }
  bool capture(int, int, int, int, int, int, Picture*) override { return false; }
  void capture_wanted(bool) override {}
  void capture_reset() override {}
  bool ocr(const Picture&, std::vector<Line>*) override { return false; }
  bool mouse(bool*, bool*, int*, int*) override { return false; }
  bool pointer(int*, int*) override { return false; }
  bool point_on_league(int, int) override { return false; }
  bool key_down(int) override { return false; }
  Settings league_settings() override { return {}; }
  void lower_priority() override {}
  double cpu_seconds() override { return 0; }
  void append(const std::wstring&, const std::string&) override {}
};
}  // namespace

std::unique_ptr<Platform> make_platform() { return std::make_unique<NoPlatform>(); }

}  // namespace readers
