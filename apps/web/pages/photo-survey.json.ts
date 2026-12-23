import { cameraSurvey } from '#city/survey/register.ts';

export const prerender = true;
export const GET = () => Response.json(cameraSurvey());
