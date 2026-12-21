// PvSpeaker ships declarations under dist/types without a package types entry.
declare module "@picovoice/pvspeaker-node" {
  export const PvSpeaker: typeof import("@picovoice/pvspeaker-node/dist/types/index.js").PvSpeaker;
}
