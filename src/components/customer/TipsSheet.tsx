"use client";

import Sheet from "./Sheet";

/** Photo and measuring guidance, kept off the page (client feedback: minimal text). */
export default function TipsSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Tips for a good estimate" onClose={onClose}>
      <div className="flex flex-col gap-4 text-base text-stone-800">
        <section>
          <h3 className="font-semibold">Photos</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>Stand in a corner and photograph across the room.</li>
            <li>Then the opposite corner, and one from the doorway.</li>
            <li>Use the normal 1x camera, not 0.5x (wide angle makes rooms look bigger).</li>
            <li>Turn on the lights or open the blinds.</li>
            <li>Include doors and the full floor where you can.</li>
          </ul>
        </section>
        <section>
          <h3 className="font-semibold">Measuring</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>One wall is enough to make the estimate much more accurate.</li>
            <li>Measure along the floor, wall to wall.</li>
            <li>Don&apos;t include closets: they&apos;re added separately.</li>
          </ul>
        </section>
      </div>
    </Sheet>
  );
}
