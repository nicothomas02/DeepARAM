// For lab.json only: in the browser there is no Node `module`. (node.json gets Node's own from @types/node.)

/** The calc files also export their functions to Node (tests/data/test_data_lab_tools.py). */
declare var module: { exports: unknown } | undefined;
