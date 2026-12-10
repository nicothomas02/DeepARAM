// The Simulator's WebAssembly engine as the worker sees it (replay-data/mayhem_sim.js, built by emscripten).

interface MayhemSimModule {
  callMain(args: string[]): number | undefined;
  FS: {
    mkdir(path: string): void;
    writeFile(path: string, data: string): void;
    readFile(path: string, opts: { encoding: "utf8" }): string;
    unlink(path: string): void;
  };
}

declare function MayhemSim(opts: {
  locateFile(path: string): string;
  /** The threaded build (mayhem_sim_mt.js): the script its threads load. */
  mainScriptUrlOrBlob?: string;
  print(s: string): void;
  printErr(s: string): void;
}): Promise<MayhemSimModule>;

/** A request from the page: the engine's command line. */
interface SimWorkerRequest {
  id: number;
  args: string[];
  /** Rules-file model keys for this run (sim-worker.js writes a copy of the rules with them set). */
  model?: Record<string, number>;
}
