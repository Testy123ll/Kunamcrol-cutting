interface EdgeBandingBoxProps {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
  onChange: (next: {
    tapeTop: boolean;
    tapeBottom: boolean;
    tapeLeft: boolean;
    tapeRight: boolean;
  }) => void;
}

export function EdgeBandingBox({
  top,
  bottom,
  left,
  right,
  onChange,
}: EdgeBandingBoxProps) {
  const toggle = (side: "tapeTop" | "tapeBottom" | "tapeLeft" | "tapeRight") => {
    const next = {
      tapeTop: top,
      tapeBottom: bottom,
      tapeLeft: left,
      tapeRight: right,
    };
    next[side] = !next[side];
    onChange(next);
  };

  const count = (top ? 1 : 0) + (bottom ? 1 : 0) + (left ? 1 : 0) + (right ? 1 : 0);

  return (
    <div className="flex items-center gap-2.5">
      {/* Visual 4-edge box like CutList Optimizer */}
      <div
        className="relative grid h-11 w-14 grid-cols-3 grid-rows-3 rounded border border-[#CBD5E1] bg-white p-0.5"
        aria-label="Select edges for banding"
      >
        <button
          type="button"
          title="Top edge (Length)"
          aria-label="Top edge"
          onClick={() => toggle("tapeTop")}
          className={`col-start-2 row-start-1 h-2 rounded-sm cursor-pointer ${
            top ? "bg-[#0F62FE]" : "bg-[#E2E8F0] hover:bg-[#94A3B8]"
          }`}
        />
        <button
          type="button"
          title="Left edge (Width)"
          aria-label="Left edge"
          onClick={() => toggle("tapeLeft")}
          className={`col-start-1 row-start-2 w-2 rounded-sm cursor-pointer ${
            left ? "bg-[#0F62FE]" : "bg-[#E2E8F0] hover:bg-[#94A3B8]"
          }`}
        />
        <div className="col-start-2 row-start-2 flex items-center justify-center text-[9px] font-bold text-[#5A6475]">
          {count}
        </div>
        <button
          type="button"
          title="Right edge (Width)"
          aria-label="Right edge"
          onClick={() => toggle("tapeRight")}
          className={`col-start-3 row-start-2 justify-self-end w-2 rounded-sm cursor-pointer ${
            right ? "bg-[#0F62FE]" : "bg-[#E2E8F0] hover:bg-[#94A3B8]"
          }`}
        />
        <button
          type="button"
          title="Bottom edge (Length)"
          aria-label="Bottom edge"
          onClick={() => toggle("tapeBottom")}
          className={`col-start-2 row-start-3 self-end h-2 rounded-sm cursor-pointer ${
            bottom ? "bg-[#0F62FE]" : "bg-[#E2E8F0] hover:bg-[#94A3B8]"
          }`}
        />
      </div>

      <div className="flex flex-wrap gap-1 text-[11px]">
        {(
          [
            ["tapeTop", "T", top],
            ["tapeBottom", "B", bottom],
            ["tapeLeft", "L", left],
            ["tapeRight", "R", right],
          ] as const
        ).map(([key, short, active]) => (
          <button
            key={key}
            type="button"
            onClick={() => toggle(key)}
            className={`rounded border px-2 py-1 font-bold cursor-pointer ${
              active
                ? "border-[#0F62FE] bg-[#EDF4FF] text-[#0F62FE]"
                : "border-[#DFE3EA] bg-white text-[#5A6475]"
            }`}
          >
            {short}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            const allOn = count === 4;
            onChange({
              tapeTop: !allOn,
              tapeBottom: !allOn,
              tapeLeft: !allOn,
              tapeRight: !allOn,
            });
          }}
          className="rounded border border-[#DFE3EA] bg-white px-2 py-1 font-semibold text-[#0F62FE] hover:bg-[#EDF4FF] cursor-pointer"
        >
          {count === 4 ? "None" : "All"}
        </button>
      </div>
    </div>
  );
}
