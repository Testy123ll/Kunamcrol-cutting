import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Plus, Trash2, UserPlus } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useOffline } from "@/context/OfflineContext";
import { generateTempOfflineRef } from "@/lib/offlineDb";
import { supabase } from "@/lib/supabase";
import {
  calculateEdgeBandingMeters,
  formatFromMm,
  formatNairaFromKobo,
  nairaToKobo,
  pieceIndexToLetter,
  toWholeMm,
  UNIT_FACTORS,
} from "@/lib/format";
import { calculateJobTotals } from "@/lib/moneyRules";
import { groupBoardsByLayout, plan, type GrainDirection, type PlanResult } from "@/lib/planner";
import type { BoardSource, Customer, JobDetail, UnitType } from "@/types/database";
import { BoardDiagramSvg, pieceHue } from "@/components/cutting/BoardDiagramSvg";
import { EdgeBandingBox } from "@/components/cutting/EdgeBandingBox";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { LoadingState } from "@/components/ui/StateViews";

interface PieceRowForm {
  id: string;
  label: string;
  length: string;
  width: string;
  qty: string;
  priceNaira: string;
  tapeTop: boolean;
  tapeBottom: boolean;
  tapeLeft: boolean;
  tapeRight: boolean;
  grain: "follow" | GrainDirection;
}

export function NewJobPage() {
  const { staff, settings } = useAuth();
  const { online, enqueueOfflineJob } = useOffline();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const editJobId = searchParams.get("edit");
  const [editQuoteNumber, setEditQuoteNumber] = useState<string | null>(null);
  const [groupIdentical, setGroupIdentical] = useState(true);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [customerId, setCustomerId] = useState("");
  const [showQuickCust, setShowQuickCust] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickPhone, setQuickPhone] = useState("");

  const [boardSource, setBoardSource] = useState<BoardSource>("affiliate");
  const [boardName, setBoardName] = useState("MDF");
  const [boardColour, setBoardColour] = useState("White");
  const [thickness, setThickness] = useState("18mm");
  const [boardNote, setBoardNote] = useState("");
  const [unit, setUnit] = useState<UnitType>("mm");
  const [boardL, setBoardL] = useState("2440");
  const [boardW, setBoardW] = useState("1220");
  const [kerf, setKerf] = useState(String(settings.saw_cut_mm));
  const [edgeTape, setEdgeTape] = useState(String(settings.edge_tape_mm ?? 0));
  const [trim, setTrim] = useState(String(settings.edge_trim_mm));
  const [minOffcutMm, setMinOffcutMm] = useState(String(settings.min_offcut_mm ?? 100));
  const [grainDirection, setGrainDirection] = useState<GrainDirection>("none");
  const [edgeBandingNote, setEdgeBandingNote] = useState("");
  const [boardsSupplied, setBoardsSupplied] = useState("1");

  const [rows, setRows] = useState<PieceRowForm[]>([
    {
      id: crypto.randomUUID(),
      label: "Cabinet Side",
      length: "400",
      width: "400",
      qty: "12",
      priceNaira: "500",
      tapeTop: false,
      tapeBottom: false,
      tapeLeft: false,
      tapeRight: false,
      grain: "follow",
    },
    {
      id: crypto.randomUUID(),
      label: "Shelf",
      length: "300",
      width: "300",
      qty: "13",
      priceNaira: "400",
      tapeTop: false,
      tapeBottom: false,
      tapeLeft: false,
      tapeRight: false,
      grain: "follow",
    },
  ]);

  const [planResult, setPlanResult] = useState<PlanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.from("customers").select("*").order("full_name");
    const list = (data as Customer[]) ?? [];
    setCustomers(list);
    if (list.length > 0 && !editJobId) setCustomerId((prev) => prev || list[0].id);

    if (editJobId && online) {
      const { data: det } = await supabase.rpc("get_job_detail", { p_job_id: editJobId });
      if (det) {
        const job = det as JobDetail;
        setEditQuoteNumber(job.receipt_number ?? job.quote_number);
        setCustomerId(job.customer_id);
        setBoardSource(job.board_source);
        setBoardName(job.board_name);
        setBoardColour(job.board_colour);
        setThickness(job.thickness);
        setBoardNote(job.board_note);
        setUnit(job.unit);
        setBoardL(formatFromMm(job.board_length_mm, job.unit));
        setBoardW(formatFromMm(job.board_width_mm, job.unit));
        setKerf(formatFromMm(job.kerf_mm, job.unit));
        setEdgeTape(formatFromMm(job.edge_tape_mm ?? 0, job.unit));
        setTrim(formatFromMm(job.trim_mm, job.unit));
        setMinOffcutMm(String(job.min_offcut_mm ?? 100));
        setGrainDirection(job.grain_direction ?? "none");
        setEdgeBandingNote(job.edge_banding_note ?? "");
        if (job.boards_supplied !== null) setBoardsSupplied(String(job.boards_supplied));
        if (job.pieces.length > 0) {
          setRows(
            job.pieces.map((p) => ({
              id: p.id,
              label: p.label,
              length: formatFromMm(p.length_mm, job.unit),
              width: formatFromMm(p.width_mm, job.unit),
              qty: String(p.quantity),
              priceNaira: String(Math.round(p.unit_price_kobo / 100)),
              tapeTop: Boolean(p.tape_top),
              tapeBottom: Boolean(p.tape_bottom),
              tapeLeft: Boolean(p.tape_left),
              tapeRight: Boolean(p.tape_right),
              grain: p.grain_direction ?? "follow",
            }))
          );
        }
      }
    }
    setLoading(false);
  }, [editJobId, online]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const handleUnitChange = (nextUnit: UnitType) => {
    const oldF = UNIT_FACTORS[unit];
    const newF = UNIT_FACTORS[nextUnit];
    const conv = (v: string) => {
      const n = parseFloat(v);
      return Number.isFinite(n) ? String(Math.round(((n * oldF) / newF) * 100) / 100) : v;
    };
    setBoardL(conv(boardL));
    setBoardW(conv(boardW));
    setKerf(conv(kerf));
    setEdgeTape(conv(edgeTape));
    setTrim(conv(trim));
    setRows((prev) =>
      prev.map((r) => ({ ...r, length: conv(r.length), width: conv(r.width) }))
    );
    setUnit(nextUnit);
  };

  const handleQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (quickName.trim().length < 2 || quickPhone.trim().length < 7) {
      setError("Customer name and phone number are required.");
      return;
    }
    const { data, error: insErr } = await supabase
      .from("customers")
      .insert({
        full_name: quickName.trim(),
        phone: quickPhone.trim(),
        created_by: staff?.id ?? null,
      })
      .select("*")
      .single();
    if (insErr || !data) {
      setError(insErr?.message ?? "Failed to create customer");
      return;
    }
    const c = data as Customer;
    setCustomers((prev) => [c, ...prev]);
    setCustomerId(c.id);
    setQuickName("");
    setQuickPhone("");
    setShowQuickCust(false);
  };

  const runPlanner = (): PlanResult => {
    const sawKerfMm = kerf.trim() === "" ? 3 : toWholeMm(parseFloat(kerf), unit);
    const tapeDeductMm = Math.max(
      0,
      edgeTape.trim() === "" ? 0 : toWholeMm(parseFloat(edgeTape), unit)
    );
    const res = plan({
      boardL: toWholeMm(parseFloat(boardL), unit),
      boardW: toWholeMm(parseFloat(boardW), unit),
      kerf: sawKerfMm,
      trim: trim.trim() === "" ? 0 : toWholeMm(parseFloat(trim), unit),
      minOffcutMm: Math.max(0, Math.round(Number(minOffcutMm) || 0)),
      pieces: rows.map((r) => {
        const deductL = (r.tapeLeft ? tapeDeductMm : 0) + (r.tapeRight ? tapeDeductMm : 0);
        const deductW = (r.tapeTop ? tapeDeductMm : 0) + (r.tapeBottom ? tapeDeductMm : 0);
        return {
          l: Math.max(1, toWholeMm(parseFloat(r.length), unit) - deductL),
          w: Math.max(1, toWholeMm(parseFloat(r.width), unit) - deductW),
          qty: Number(r.qty),
          grain: r.grain === "follow" ? grainDirection : r.grain,
        };
      }),
    });
    setPlanResult(res);
    return res;
  };

  const edgeBandingMeters = useMemo(
    () =>
      calculateEdgeBandingMeters(
        rows.map((r) => ({
          lengthMm: toWholeMm(parseFloat(r.length || "0"), unit) || 0,
          widthMm: toWholeMm(parseFloat(r.width || "0"), unit) || 0,
          quantity: Number(r.qty) || 0,
          tapeTop: r.tapeTop,
          tapeBottom: r.tapeBottom,
          tapeLeft: r.tapeLeft,
          tapeRight: r.tapeRight,
        }))
      ),
    [rows, unit]
  );

  const totals = useMemo(() => {
    try {
      const priced = rows.map((r) => ({
        quantity: Number(r.qty) || 0,
        unitPriceKobo: nairaToKobo(Number(r.priceNaira)),
      }));
      return calculateJobTotals(priced);
    } catch {
      return { piecesTotalKobo: 0, totalKobo: 0 };
    }
  }, [rows]);

  const handleSaveQuote = async () => {
    setError(null);
    if (!customerId) {
      setError("Select or create a customer first.");
      return;
    }
    if (!boardName.trim() || !boardColour.trim()) {
      setError("Board name and colour are required.");
      return;
    }
    for (let i = 0; i < rows.length; i++) {
      const p = Number(rows[i].priceNaira);
      if (rows[i].priceNaira.trim() === "" || !Number.isFinite(p) || p < 0) {
        setError(`Row ${i + 1}: enter a valid whole Naira price each.`);
        return;
      }
    }

    const res = runPlanner();
    if (!res.ok) {
      setError(res.errors.join(" "));
      return;
    }

    setSaving(true);
    const sawKerfMm = kerf.trim() === "" ? 3 : toWholeMm(parseFloat(kerf), unit);
    const tapeSpaceMm = edgeTape.trim() === "" ? 0 : toWholeMm(parseFloat(edgeTape), unit);
    if (!online) {
      const clientOfflineId = crypto.randomUUID();
      const tempRef = generateTempOfflineRef(clientOfflineId);
      const cust = customers.find((c) => c.id === customerId);
      await enqueueOfflineJob({
        clientOfflineId,
        tempRef,
        customerId,
        customerName: cust?.full_name ?? "Customer",
        customerPhone: cust?.phone ?? "",
        boardName: boardName.trim(),
        boardColour: boardColour.trim(),
        thickness: thickness.trim(),
        boardSource,
        boardNote: boardNote.trim(),
        unit,
        boardLengthMm: res.boardL,
        boardWidthMm: res.boardW,
        kerfMm: sawKerfMm,
        edgeTapeMm: Math.max(0, tapeSpaceMm),
        trimMm: res.trim,
        grainDirection,
        edgeBandingNote: edgeBandingNote.trim(),
        boardsSupplied:
          boardSource === "own" ? Math.max(0, parseInt(boardsSupplied || "0", 10)) : null,
        boardsNeeded: res.boardsNeeded,
        totalPieces: res.totalPieces,
        totalCuts: res.totalCuts,
        wastePct: res.wastePct,
        totalKobo: totals.totalKobo,
        pieces: rows.map((r, i) => ({
          piece_letter: pieceIndexToLetter(i),
          label: r.label.trim(),
          length_mm: toWholeMm(parseFloat(r.length), unit),
          width_mm: toWholeMm(parseFloat(r.width), unit),
          quantity: Number(r.qty),
          unit_price_kobo: nairaToKobo(Number(r.priceNaira)),
          tape_top: r.tapeTop,
          tape_bottom: r.tapeBottom,
          tape_left: r.tapeLeft,
          tape_right: r.tapeRight,
          grain_direction: r.grain === "follow" ? grainDirection : r.grain,
        })),
        boards: res.boards,
        planJson: { strategy: res.strategy, minBoardsByArea: res.minBoardsByArea },
        syncStatus: "not_synced",
        createdAt: new Date().toISOString(),
      });
      setSaving(false);
      navigate("/jobs");
      return;
    }

    if (editJobId) {
      const { data: updData, error: updErr } = await supabase.rpc("update_cutting_job", {
        p_job_id: editJobId,
        p_customer_id: customerId,
        p_board_name: boardName.trim(),
        p_board_colour: boardColour.trim(),
        p_thickness: thickness.trim(),
        p_board_source: boardSource,
        p_board_note: boardNote.trim(),
        p_unit: unit,
        p_board_length_mm: res.boardL,
        p_board_width_mm: res.boardW,
        p_kerf_mm: sawKerfMm,
        p_edge_tape_mm: Math.max(0, tapeSpaceMm),
        p_trim_mm: res.trim,
        p_boards_supplied: boardSource === "own" ? Math.max(0, parseInt(boardsSupplied || "0", 10)) : null,
        p_boards_needed: res.boardsNeeded,
        p_total_pieces: res.totalPieces,
        p_total_cuts: res.totalCuts,
        p_waste_pct: res.wastePct,
        p_pieces: rows.map((r, i) => ({
          piece_letter: pieceIndexToLetter(i),
          label: r.label.trim(),
          length_mm: toWholeMm(parseFloat(r.length), unit),
          width_mm: toWholeMm(parseFloat(r.width), unit),
          quantity: Number(r.qty),
          unit_price_kobo: nairaToKobo(Number(r.priceNaira)),
          tape_top: r.tapeTop,
          tape_bottom: r.tapeBottom,
          tape_left: r.tapeLeft,
          tape_right: r.tapeRight,
          grain_direction: r.grain === "follow" ? grainDirection : r.grain,
        })),
        p_boards: res.boards,
        p_plan_json: { strategy: res.strategy, minBoardsByArea: res.minBoardsByArea },
        p_grain_direction: grainDirection,
        p_edge_banding_note: edgeBandingNote.trim(),
        p_min_offcut_mm: Math.max(0, Math.round(Number(minOffcutMm) || 0)),
      });
      setSaving(false);
      if (updErr || !updData?.job_id) {
        setError(updErr?.message ?? "Failed to update cutting job.");
        return;
      }
      navigate(`/jobs/${editJobId}`);
      return;
    }

    const { data, error: rpcErr } = await supabase.rpc("create_cutting_job", {
      p_customer_id: customerId,
      p_board_name: boardName.trim(),
      p_board_colour: boardColour.trim(),
      p_thickness: thickness.trim(),
      p_board_source: boardSource,
      p_board_note: boardNote.trim(),
      p_unit: unit,
      p_board_length_mm: res.boardL,
      p_board_width_mm: res.boardW,
      p_kerf_mm: sawKerfMm,
      p_edge_tape_mm: Math.max(0, tapeSpaceMm),
      p_trim_mm: res.trim,
      p_boards_supplied: boardSource === "own" ? Math.max(0, parseInt(boardsSupplied || "0", 10)) : null,
      p_boards_needed: res.boardsNeeded,
      p_total_pieces: res.totalPieces,
      p_total_cuts: res.totalCuts,
      p_waste_pct: res.wastePct,
      p_pieces: rows.map((r, i) => ({
        piece_letter: pieceIndexToLetter(i),
        label: r.label.trim(),
        length_mm: toWholeMm(parseFloat(r.length), unit),
        width_mm: toWholeMm(parseFloat(r.width), unit),
        quantity: Number(r.qty),
        unit_price_kobo: nairaToKobo(Number(r.priceNaira)),
        tape_top: r.tapeTop,
        tape_bottom: r.tapeBottom,
        tape_left: r.tapeLeft,
        tape_right: r.tapeRight,
        grain_direction: r.grain === "follow" ? grainDirection : r.grain,
      })),
      p_boards: res.boards,
      p_plan_json: { strategy: res.strategy, minBoardsByArea: res.minBoardsByArea },
      p_grain_direction: grainDirection,
      p_edge_banding_note: edgeBandingNote.trim(),
      p_min_offcut_mm: Math.max(0, Math.round(Number(minOffcutMm) || 0)),
    });
    setSaving(false);

    if (rpcErr || !data?.job_id) {
      setError(rpcErr?.message ?? "Failed to save cutting job.");
      return;
    }

    navigate(`/jobs/${data.job_id as string}`);
  };

  if (loading) return <LoadingState message="Loading customers & settings..." />;

  const suppliedCount =
    boardSource === "own" ? Math.max(0, parseInt(boardsSupplied || "0", 10)) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-[#151922]">
            {editQuoteNumber ? `Edit Cut Plan — ${editQuoteNumber}` : "New Cutting Job"}
          </h1>
          <p className="text-sm text-[#5A6475]">
            Straight edge-to-edge cuts only. Checks multiple strategies for the best cut.
          </p>
        </div>
        {editJobId ? (
          <Button variant="outline" size="sm" onClick={() => navigate(`/jobs/${editJobId}`)}>
            <ArrowLeft className="h-4 w-4" />
            Back to Job
          </Button>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm font-medium text-[#991B1B]">
          {error}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-12">
        <div id="selection-panel" className="space-y-4 lg:col-span-5">
          {/* Customer */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#151922]">1. Customer</h2>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowQuickCust((v) => !v)}
              >
                <UserPlus className="h-4 w-4" />
                Quick Add
              </Button>
            </div>

            <select
              aria-label="Select Customer"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="min-h-12 w-full rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
            >
              <option value="">Select customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name} ({c.phone})
                </option>
              ))}
            </select>

            {showQuickCust ? (
              <form onSubmit={(e) => void handleQuickCustomer(e)} className="space-y-2 rounded-lg bg-[#F7F8FA] p-3">
                <Input label="Name *" value={quickName} onChange={(e) => setQuickName(e.target.value)} />
                <Input label="Phone *" value={quickPhone} onChange={(e) => setQuickPhone(e.target.value)} />
                <Button type="submit" size="sm" className="w-full">
                  Save Customer
                </Button>
              </form>
            ) : null}
          </Card>

          {/* Board */}
          <Card className="space-y-3">
            <h2 className="text-base font-bold text-[#151922]">2. Board &amp; Machine</h2>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Board Name *" value={boardName} onChange={(e) => setBoardName(e.target.value)} />
              <Input label="Colour *" value={boardColour} onChange={(e) => setBoardColour(e.target.value)} />
              <Input label="Thickness" value={thickness} onChange={(e) => setThickness(e.target.value)} />
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#5A6475]">Units</label>
                <select
                  aria-label="Units"
                  value={unit}
                  onChange={(e) => handleUnitChange(e.target.value as UnitType)}
                  className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                >
                  <option value="mm">mm</option>
                  <option value="cm">cm</option>
                  <option value="in">inches</option>
                  <option value="ft">feet</option>
                </select>
              </div>
              <Input label={`Board Length (${unit})`} type="number" step="any" value={boardL} onChange={(e) => setBoardL(e.target.value)} />
              <Input label={`Board Width (${unit})`} type="number" step="any" value={boardW} onChange={(e) => setBoardW(e.target.value)} />
              <Input label={`Saw Cut / Kerf (${unit})`} type="number" step="any" value={kerf} onChange={(e) => setKerf(e.target.value)} />
              <Input label={`Tape Thickness Deduct (${unit})`} type="number" step="any" min="0" value={edgeTape} onChange={(e) => setEdgeTape(e.target.value)} />
              <Input label={`Edge Trim (${unit})`} type="number" step="any" value={trim} onChange={(e) => setTrim(e.target.value)} />
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#5A6475]">Board Grain Direction</label>
                <select
                  aria-label="Grain Direction"
                  value={grainDirection}
                  onChange={(e) => setGrainDirection(e.target.value as GrainDirection)}
                  className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                >
                  <option value="none">No grain (Rotate 90°)</option>
                  <option value="along_length">Horizontal → (Along Length)</option>
                  <option value="along_width">Vertical ↓ (Along Width)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Edge Banding Type / Colour"
                placeholder="e.g. 2mm PVC White"
                value={edgeBandingNote}
                onChange={(e) => setEdgeBandingNote(e.target.value)}
              />
              <Input
                label="Min Usable Offcut (mm)"
                type="number"
                min="0"
                value={minOffcutMm}
                onChange={(e) => setMinOffcutMm(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#5A6475]">Boards From</label>
                <select
                  value={boardSource}
                  onChange={(e) => setBoardSource(e.target.value as BoardSource)}
                  className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                >
                  <option value="affiliate">Affiliate Shop</option>
                  <option value="own">Customer&apos;s Own Boards</option>
                </select>
              </div>
              {boardSource === "own" ? (
                <Input
                  label="Boards Supplied"
                  type="number"
                  min="0"
                  value={boardsSupplied}
                  onChange={(e) => setBoardsSupplied(e.target.value)}
                />
              ) : (
                <Input
                  label="Affiliate Receipt Note"
                  placeholder="Optional ref"
                  value={boardNote}
                  onChange={(e) => setBoardNote(e.target.value)}
                />
              )}
            </div>
          </Card>

          {/* Pieces */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#151922]">3. Pieces Wanted ({unit})</h2>
              <span className="font-mono-tabular text-sm font-bold text-[#0F62FE]">
                {formatNairaFromKobo(totals.totalKobo)}
              </span>
            </div>

            <div className="space-y-2.5">
              {rows.map((r, i) => (
                <div key={r.id} className="space-y-2 rounded-lg border border-[#DFE3EA] bg-[#FAFBFD] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#151922]">
                      <span
                        className="mr-1.5 inline-block h-3 w-3 rounded-sm border border-black/20 align-middle"
                        style={{ backgroundColor: pieceHue(i) }}
                      />
                      Piece {pieceIndexToLetter(i)}
                    </span>
                    {rows.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                        className="text-xs font-medium text-[#991B1B] hover:underline cursor-pointer"
                      >
                        <Trash2 className="inline h-3.5 w-3.5" /> Remove
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Input label="Length" type="number" step="any" value={r.length} onChange={(e) => setRows((p) => p.map((x) => (x.id === r.id ? { ...x, length: e.target.value } : x)))} />
                    <Input label="Width" type="number" step="any" value={r.width} onChange={(e) => setRows((p) => p.map((x) => (x.id === r.id ? { ...x, width: e.target.value } : x)))} />
                    <Input label="Qty" type="number" min="1" value={r.qty} onChange={(e) => setRows((p) => p.map((x) => (x.id === r.id ? { ...x, qty: e.target.value } : x)))} />
                    <Input label="Price Each (₦)" type="number" min="0" value={r.priceNaira} onChange={(e) => setRows((p) => p.map((x) => (x.id === r.id ? { ...x, priceNaira: e.target.value } : x)))} />
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <span className="block text-[11px] font-medium text-[#5A6475]">
                      Edge Banding (Click edges: Top, Bottom, Left, Right)
                    </span>
                    <EdgeBandingBox
                      top={r.tapeTop}
                      bottom={r.tapeBottom}
                      left={r.tapeLeft}
                      right={r.tapeRight}
                      onChange={(next) =>
                        setRows((p) => p.map((x) => (x.id === r.id ? { ...x, ...next } : x)))
                      }
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-1 text-[11px]">
                    <span className="font-medium text-[#5A6475]">Grain:</span>
                    <select
                      aria-label={`Piece ${pieceIndexToLetter(i)} grain`}
                      value={r.grain}
                      onChange={(e) =>
                        setRows((p) =>
                          p.map((x) =>
                            x.id === r.id
                              ? { ...x, grain: e.target.value as "follow" | GrainDirection }
                              : x
                          )
                        )
                      }
                      className="rounded-md border border-[#DFE3EA] bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="follow">Follow Board</option>
                      <option value="none">No grain (Rotate)</option>
                      <option value="along_length">Horizontal → (Length)</option>
                      <option value="along_width">Vertical ↓ (Width)</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setRows((prev) => [
                    ...prev,
                    {
                      id: crypto.randomUUID(),
                      label: "",
                      length: "",
                      width: "",
                      qty: "1",
                      priceNaira: "",
                      tapeTop: false,
                      tapeBottom: false,
                      tapeLeft: false,
                      tapeRight: false,
                      grain: "follow",
                    },
                  ])
                }
              >
                <Plus className="h-4 w-4" />
                Add Size
              </Button>
              <Button type="button" variant="secondary" onClick={() => runPlanner()}>
                Plan the Cuts
              </Button>
            </div>

            <Button className="w-full" size="lg" disabled={saving} onClick={() => void handleSaveQuote()}>
              {saving
                ? "Saving..."
                : editJobId
                  ? "Update Quote & Cut Plan"
                  : online
                    ? "Save as Quote"
                    : "Save Offline (Not yet synced)"}
            </Button>
          </Card>
        </div>

        {/* Live Plan Output */}
        <div className="space-y-4 lg:col-span-7">
          {!planResult ? (
            <Card className="py-12 text-center text-sm text-[#5A6475]">
              Tap <strong>Plan the Cuts</strong> or <strong>Save as Quote</strong> to generate the board diagrams and cutting order.
            </Card>
          ) : !planResult.ok ? (
            <Card className="border-[#FECACA] bg-[#FEF2F2] text-sm text-[#991B1B]">
              <div className="font-bold">Please fix this first:</div>
              <ul className="mt-1 list-disc pl-5">
                {planResult.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <Card><div className="text-xs text-[#5A6475]">Boards Needed</div><div className="font-mono-tabular text-xl font-bold">{planResult.boardsNeeded}</div></Card>
                <Card><div className="text-xs text-[#5A6475]">Total Pieces</div><div className="font-mono-tabular text-xl font-bold">{planResult.totalPieces}</div></Card>
                <Card><div className="text-xs text-[#5A6475]">Waste</div><div className="font-mono-tabular text-xl font-bold">{planResult.wastePct}%</div></Card>
                <Card><div className="text-xs text-[#5A6475]">Total Cuts</div><div className="font-mono-tabular text-xl font-bold">{planResult.totalCuts}</div></Card>
                <Card><div className="text-xs text-[#5A6475]">Edge Banding</div><div className="font-mono-tabular text-xl font-bold text-[#0F62FE]">{edgeBandingMeters} m</div></Card>
              </div>

              {suppliedCount !== null && suppliedCount < planResult.boardsNeeded ? (
                <Card className="border-[#FDE68A] bg-[#FFFBEB] text-xs font-medium text-[#92400E]">
                  <strong>Not enough boards:</strong> Customer supplied {suppliedCount}, but{" "}
                  {planResult.boardsNeeded} needed ({planResult.boardsNeeded - suppliedCount} more
                  needed — extra boards are bought from the affiliate on a separate receipt).
                </Card>
              ) : null}

              <Card className="flex flex-wrap items-center justify-between gap-2 bg-[#EDF4FF] text-xs text-[#0F62FE]">
                <span>
                  Best layout found ({planResult.strategy}) • Min by area: {planResult.minBoardsByArea} board(s). Not a proven global optimum.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      document
                        .getElementById("selection-panel")
                        ?.scrollIntoView({ behavior: "smooth" })
                    }
                    className="rounded-md bg-white px-2.5 py-1 font-semibold text-[#0F62FE] cursor-pointer"
                  >
                    ← Back to Selection
                  </button>
                  {groupBoardsByLayout(planResult.boards).length < planResult.boards.length ? (
                    <button
                      type="button"
                      onClick={() => setGroupIdentical((v) => !v)}
                      className="rounded-md bg-white px-2.5 py-1 font-semibold text-[#0F62FE] cursor-pointer"
                    >
                      {groupIdentical ? "Expand Boards" : "Group Identical"}
                    </button>
                  ) : null}
                </div>
              </Card>

              {(groupIdentical
                ? groupBoardsByLayout(planResult.boards).map((g) => ({
                    board: g.representative,
                    boardIndex: g.boardNumbers[0],
                    title:
                      g.count > 1
                        ? `Boards ${g.boardNumbers.join(", ")} (×${g.count} identical layouts)`
                        : `Board ${g.boardNumbers[0]} of ${planResult.boardsNeeded}`,
                  }))
                : planResult.boards.map((b, bi) => ({
                    board: b,
                    boardIndex: bi + 1,
                    title: `Board ${bi + 1} of ${planResult.boardsNeeded}`,
                  }))
              ).map(({ board: b, boardIndex, title }) => (
                <Card key={boardIndex} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-[#151922]">{title}</h3>
                    <span className="text-xs text-[#5A6475]">
                      {b.cuts.length} cuts • {b.offcuts.length} usable offcut(s) ≥ {minOffcutMm || 0}mm
                    </span>
                  </div>
                  <BoardDiagramSvg
                    boardIndex={boardIndex}
                    boardL={planResult.boardL}
                    boardW={planResult.boardW}
                    trim={planResult.trim}
                    kerf={planResult.kerf}
                    unit={unit}
                    pieces={b.pieces}
                    cuts={b.cuts}
                    leftovers={b.leftovers}
                    pieceSpecs={rows.map((r) => ({
                      tape_top: r.tapeTop,
                      tape_bottom: r.tapeBottom,
                      tape_left: r.tapeLeft,
                      tape_right: r.tapeRight,
                    }))}
                    grainDirection={grainDirection}
                  />
                  {b.offcuts.length > 0 ? (
                    <div className="text-xs text-[#5A6475]">
                      <strong>Reusable offcuts:</strong>{" "}
                      {b.offcuts
                        .map((o) => `${formatFromMm(o.w, unit)} × ${formatFromMm(o.h, unit)} ${unit}`)
                        .join(" • ")}
                    </div>
                  ) : null}
                </Card>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
