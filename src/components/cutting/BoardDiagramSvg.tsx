import { formatFromMm, pieceIndexToLetter } from "@/lib/format";
import type { CutLine, PlacedPiece, Rect } from "@/lib/planner";
import type { UnitType } from "@/types/database";

interface PieceTapeSpec {
  tape_top?: boolean;
  tape_bottom?: boolean;
  tape_left?: boolean;
  tape_right?: boolean;
}

interface BoardDiagramSvgProps {
  boardIndex: number;
  boardL: number;
  boardW: number;
  trim: number;
  kerf: number;
  unit: UnitType;
  pieces: PlacedPiece[];
  cuts: CutLine[];
  leftovers: Rect[];
  pieceSpecs?: PieceTapeSpec[];
  grainDirection?: "none" | "along_length" | "along_width";
}

export function pieceHue(i: number): string {
  return `hsl(${(i * 67 + 20) % 360} 70% 86%)`;
}

export function BoardDiagramSvg({
  boardIndex,
  boardL,
  boardW,
  trim,
  kerf,
  unit,
  pieces,
  cuts,
  leftovers,
  pieceSpecs,
  grainDirection = "none",
}: BoardDiagramSvgProps) {
  const UL = Math.max(boardL - 2 * trim, 1);
  const UW = Math.max(boardW - 2 * trim, 1);
  const m = Math.round(boardL / 18);
  const rr = Math.round(boardL / 90);
  const fs0 = boardL / 40;
  const kw = Math.max(kerf, boardL / 600);
  const patId = `hatch-${boardIndex}`;

  return (
    <div className="overflow-x-auto rounded-lg border border-[#DFE3EA] bg-[#FAFAFA]">
      <svg
        viewBox={`${-m} ${-m} ${boardL + 2 * m} ${boardW + 2 * m}`}
        className="block h-auto w-full min-w-[320px]"
        role="img"
        aria-label={`Cutting diagram for board ${boardIndex}`}
        fontFamily="Inter, system-ui, sans-serif"
      >
        <defs>
          <pattern
            id={patId}
            width={boardL / 60}
            height={boardL / 60}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width={boardL / 60} height={boardL / 60} fill="#f1f3f6" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2={boardL / 60}
              stroke="#c9ced8"
              strokeWidth={boardL / 700}
            />
          </pattern>
        </defs>

        <rect
          x="0"
          y="0"
          width={boardL}
          height={boardW}
          fill="#e8dcc8"
          stroke="#1f2430"
          strokeWidth={boardL / 500}
        />
        <rect x={trim} y={trim} width={UL} height={UW} fill="#ffffff" />

        {leftovers.map((r, idx) => {
          const lbl = `${formatFromMm(r.w, unit)}×${formatFromMm(r.h, unit)}`;
          const fs = Math.min((r.w * 0.9) / (lbl.length * 0.58), r.h * 0.42, fs0 * 0.85);
          return (
            <g key={`l-${idx}`}>
              <rect
                x={trim + r.x}
                y={trim + r.y}
                width={r.w}
                height={r.h}
                fill={`url(#${patId})`}
                stroke="#9aa1b0"
                strokeWidth={boardL / 900}
                strokeDasharray={`${boardL / 150} ${boardL / 200}`}
              />
              {fs >= boardL / 110 && Math.min(r.w, r.h) >= 100 ? (
                <text
                  x={trim + r.x + r.w / 2}
                  y={trim + r.y + r.h / 2 + fs * 0.35}
                  fontSize={fs}
                  textAnchor="middle"
                  fill="#6b7280"
                >
                  {lbl}
                </text>
              ) : null}
            </g>
          );
        })}

        {pieces.map((p, idx) => {
          const x = trim + p.x;
          const y = trim + p.y;
          const lbl = `${formatFromMm(p.w, unit)}×${formatFromMm(p.h, unit)}`;
          const fs = Math.min((p.w * 0.9) / (lbl.length * 0.58), p.h * 0.4, fs0);
          const letter = pieceIndexToLetter(p.row);
          const spec = pieceSpecs?.[p.row];
          const bandW = Math.max(boardL / 280, 4);
          return (
            <g key={`p-${idx}`}>
              <rect
                x={x}
                y={y}
                width={p.w}
                height={p.h}
                fill={pieceHue(p.row)}
                stroke="#1f2430"
                strokeWidth={boardL / 700}
              />
              {spec?.tape_top ? (
                <line x1={x} y1={y + bandW / 2} x2={x + p.w} y2={y + bandW / 2} stroke="#0F62FE" strokeWidth={bandW} />
              ) : null}
              {spec?.tape_bottom ? (
                <line x1={x} y1={y + p.h - bandW / 2} x2={x + p.w} y2={y + p.h - bandW / 2} stroke="#0F62FE" strokeWidth={bandW} />
              ) : null}
              {spec?.tape_left ? (
                <line x1={x + bandW / 2} y1={y} x2={x + bandW / 2} y2={y + p.h} stroke="#0F62FE" strokeWidth={bandW} />
              ) : null}
              {spec?.tape_right ? (
                <line x1={x + p.w - bandW / 2} y1={y} x2={x + p.w - bandW / 2} y2={y + p.h} stroke="#0F62FE" strokeWidth={bandW} />
              ) : null}
              {fs >= boardL / 105 ? (
                <>
                  <text
                    x={x + p.w / 2}
                    y={y + p.h / 2 + fs * 0.35}
                    fontSize={fs}
                    textAnchor="middle"
                    fill="#1f2430"
                  >
                    {lbl}
                  </text>
                  {p.h > fs * 3 ? (
                    <text
                      x={x + fs * 0.35}
                      y={y + fs * 0.95}
                      fontSize={fs * 0.85}
                      fontWeight="700"
                      fill="#1f2430"
                    >
                      {letter}
                    </text>
                  ) : null}
                </>
              ) : Math.min(p.w, p.h) >= boardL / 95 ? (
                <text
                  x={x + p.w / 2}
                  y={y + p.h / 2 + boardL / 160}
                  fontSize={Math.min(p.w, p.h) * 0.55}
                  fontWeight="700"
                  textAnchor="middle"
                  fill="#1f2430"
                >
                  {letter}
                </text>
              ) : null}
            </g>
          );
        })}

        {cuts.map((c, ci) =>
          c.dir === "V" ? (
            <g key={`c-${ci}`}>
              <rect
                x={trim + c.pos}
                y={trim + c.region.y}
                width={kw}
                height={c.region.h}
                fill="#dc2626"
                opacity="0.85"
              />
              <circle
                cx={trim + c.pos + kw / 2}
                cy={trim + c.region.y + rr * 1.1}
                r={rr}
                fill="#dc2626"
              />
              <text
                x={trim + c.pos + kw / 2}
                y={trim + c.region.y + rr * 1.1 + rr * 0.38}
                fontSize={rr * 1.05}
                textAnchor="middle"
                fill="#ffffff"
                fontWeight="700"
              >
                {ci + 1}
              </text>
            </g>
          ) : (
            <g key={`c-${ci}`}>
              <rect
                x={trim + c.region.x}
                y={trim + c.pos}
                width={c.region.w}
                height={kw}
                fill="#dc2626"
                opacity="0.85"
              />
              <circle
                cx={trim + c.region.x + rr * 1.1}
                cy={trim + c.pos + kw / 2}
                r={rr}
                fill="#dc2626"
              />
              <text
                x={trim + c.region.x + rr * 1.1}
                y={trim + c.pos + kw / 2 + rr * 0.38}
                fontSize={rr * 1.05}
                textAnchor="middle"
                fill="#ffffff"
                fontWeight="700"
              >
                {ci + 1}
              </text>
            </g>
          )
        )}

        <text x={boardL / 2} y={-m * 0.3} fontSize={m * 0.55} textAnchor="middle" fill="#1f2430">
          {formatFromMm(boardL, unit)} {unit}
          {grainDirection === "along_length" ? " → Grain" : ""}
        </text>
        <text
          transform={`translate(${-m * 0.3},${boardW / 2}) rotate(-90)`}
          fontSize={m * 0.55}
          textAnchor="middle"
          fill="#1f2430"
        >
          {formatFromMm(boardW, unit)} {unit}
          {grainDirection === "along_width" ? " → Grain" : ""}
        </text>
      </svg>
    </div>
  );
}
