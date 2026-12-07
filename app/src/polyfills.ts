import { Buffer } from "buffer";

// Web3 and SPL Token use Buffer during module initialization as well as transaction serialization.
globalThis.Buffer ??= Buffer;
