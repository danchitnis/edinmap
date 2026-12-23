import { gzipSync } from 'node:zlib';
import { cameraSurvey } from '#city/survey/register.ts';

// Same allowlist as the static web endpoint. No geometry or image-to-house links.
export function surveyMap(castle: boolean) {
  return gzipSync(JSON.stringify({ photos: cameraSurvey(castle) }));
}
