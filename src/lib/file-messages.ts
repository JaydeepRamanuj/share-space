import { LIMITS, MB } from "./limits";

/** Plain-words file errors (docs/specs/04-files.md), shared by client and server. */
const mb = (bytes: number) => (bytes / MB).toFixed(1);

const LIMIT_MB = LIMITS.maxFileBytes / MB;

export const fileTooLargeMessage = (bytes: number) =>
  Number(mb(bytes)) <= LIMIT_MB
    ? `This file is just over the ${LIMIT_MB} MB limit.`
    : `This file is ${mb(bytes)} MB. The limit is ${LIMIT_MB} MB.`;

export const roomFullMessage = () => `This room is full (${LIMITS.maxFilesPerRoom} files).`;

export const noSpaceMessage = (freeBytes?: number) =>
  freeBytes === undefined
    ? `There isn't enough space left in this room (${LIMITS.maxRoomBytes / MB} MB in total).`
    : `There isn't enough space left in this room (${mb(Math.max(0, freeBytes))} MB free).`;
