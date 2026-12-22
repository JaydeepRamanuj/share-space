import { LIMITS, MB } from "./limits";

/** Plain-words file errors (docs/specs/04-files.md), shared by client and server. */
const mb = (bytes: number) => (bytes / MB).toFixed(1);

export const fileTooLargeMessage = (bytes: number) =>
  `This file is ${mb(bytes)} MB. The limit is ${LIMITS.maxFileBytes / MB} MB.`;

export const roomFullMessage = () => `This room is full (${LIMITS.maxFilesPerRoom} files).`;

export const noSpaceMessage = (freeBytes?: number) =>
  freeBytes === undefined
    ? `There isn't enough space left in this room (${LIMITS.maxRoomBytes / MB} MB in total).`
    : `There isn't enough space left in this room (${mb(Math.max(0, freeBytes))} MB free).`;
