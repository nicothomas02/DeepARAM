// mayhem_sim's entry point. The command line itself is mayhem::cliMain (champ_main.cpp), which the C
// interface (mayhem_capi.cpp) also runs.
#include "champ.hpp"
#include "simio.hpp"

int main(int argc, char** argv) {
    try {
        return mayhem::cliMain(argc, argv);
    } catch (const simio::Exit& e) {
        return e.code;
    }
}
