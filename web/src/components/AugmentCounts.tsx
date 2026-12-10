import { T } from "@/components/I18n";

// What a patch did to the augment pool, as signed coloured counts: "Augments +4 −3 2 changed", each named for screen
// readers. One wording on Home's recap card and the Patches index (round 3 sweep, 2026-12-07).
export default function AugmentCounts({ added, removed, changed }: { added: number; removed: number; changed: number }) {
  return (
    <span className="home-recap-sum">
      <T>Augments</T>
      {added > 0 && (
        <span className="home-recap-up">
          +{added}
          <span className="sr-only">
            {" "}
            <T ns="patches">augments added</T>
          </span>
        </span>
      )}
      {removed > 0 && (
        <span className="home-recap-down">
          −{removed}
          <span className="sr-only">
            {" "}
            <T ns="patches">removed</T>
          </span>
        </span>
      )}
      {changed > 0 && (
        <span>
          {changed} <T ns="patches">changed</T>
        </span>
      )}
    </span>
  );
}
