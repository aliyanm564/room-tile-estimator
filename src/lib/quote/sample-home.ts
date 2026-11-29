// "Try with a sample home" (demo company only): 3 fictional rooms with synthetic analyses that the
// server signs for the demo company, so the whole customer flow works without photos or AI calls.
// The analyses carry promptId SAMPLE_HOME_PROMPT_ID; because it's inside the signed JSON, it can't be
// forged, and the quote handler uses it to label the quote as a sample in the company's inbox.
import type { RoomAnalysis } from "@/lib/ai/schema";
import type { Walls } from "@/lib/estimate/merge";
import { syntheticAnalysis } from "./sample-quotes";

export const SAMPLE_HOME_PROMPT_ID = "sample-home";

const r = (low: number, likely: number, high: number) => ({ low, likely, high });

export interface SampleHomeRoom {
  name: string;
  walls: Walls;
  analysis: RoomAnalysis | null;
}

export const SAMPLE_HOME: SampleHomeRoom[] = [
  { name: "Living room", walls: { longerFt: 16, shorterFt: 13.5 }, analysis: null },
  {
    name: "Bedroom",
    walls: { longerFt: null, shorterFt: 10.5 },
    analysis: syntheticAnalysis({
      promptId: SAMPLE_HOME_PROMPT_ID,
      roomType: "bedroom",
      main: [r(12, 13, 14), r(10.5, 10.5, 10.5)],
      known: { valueFt: 10.5, which: "shortest" },
      closet: [r(5, 6, 7), r(2, 2, 2.5)],
      photos: 0,
    }),
  },
  {
    name: "Kitchen",
    walls: { longerFt: null, shorterFt: null },
    analysis: syntheticAnalysis({ promptId: SAMPLE_HOME_PROMPT_ID, roomType: "kitchen", main: [r(12, 13.5, 15), r(10, 11, 12)], island: [r(5, 6, 7), r(2.5, 3, 3.5)], photos: 0 }),
  },
];

export const isSampleHomeAnalysis = (a: RoomAnalysis | null) => a?.meta?.promptId === SAMPLE_HOME_PROMPT_ID;
