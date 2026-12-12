import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Download,
  Plus,
  Printer,
  RotateCcw,
  Tag,
  Trash2,
  Undo2,
  UserPlus,
  Zap,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useOffline } from "@/context/OfflineContext";
import { generateTempOfflineRef } from "@/lib/offlineDb";
import { supabase } from "@/lib/supabase";
import { shareOrDownloadElementPdf } from "@/lib/receiptPdf";
import { parsePastedPieceList } from "@/lib/pasteParser";
import {
  calculateEdgeBandingMeters,
  formatFromMm,
  formatNairaFromKobo,
  nairaToKobo,
  pieceIndexToLetter,
  toWholeMm,
  UNIT_FACTORS,
} from "@/lib/format";
import { calculateBoardPricingTotals } from "@/lib/moneyRules";
import {
  filterMatchingOffcuts,
  groupBoardsByLayout,
  groupIdenticalCuts,
  plan,
  type GrainDirection,
  type LayoutStyle,
  type OptimizeGoal,
  type PlannerOptions,
  type PlanResult,
  type SavedOffcutRecord,
} from "@/lib/planner";
import type { BoardSource, Customer, JobDetail, UnitType } from "@/types/database";
import { BoardDiagramSvg, pieceHue } from "@/components/cutting/BoardDiagramSvg";
import { EdgeBandingBox } from "@/components/cutting/EdgeBandingBox";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { LoadingState } from "@/components/ui/StateViews";

const LAST_BOARD_STORAGE_KEY = "kunamcrol_last_board_v1";
const BOARD_NAME_OPTIONS = ["MDF", "HDF", "Plywood", "Backboard", "Fluted Panel", "Particle Board"];
const BOARD_COLOUR_OPTIONS = ["White", "Off white", "Wenge", "Akala", "Cap", "B/m", "Dark green", "Black", "Oak"];

interface StockBoardRow {
  id: string;
  length: string;
  width: string;
  qty: string;
  unlimited: boolean;
}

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
  const [boardName, setBoardName] = useState(() => {
    try {
      const saved = localStorage.getItem(LAST_BOARD_STORAGE_KEY);
      return saved ? (JSON.parse(saved).boardName ?? "MDF") : "MDF";
    } catch {
      return "MDF";
    }
  });
  const [boardColour, setBoardColour] = useState(() => {
    try {
      const saved = localStorage.getItem(LAST_BOARD_STORAGE_KEY);
      return saved ? (JSON.parse(saved).boardColour ?? "White") : "White";
    } catch {
      return "White";
    }
  });
  const [thickness, setThickness] = useState(() => {
    try {
      const saved = localStorage.getItem(LAST_BOARD_STORAGE_KEY);
      return saved ? (JSON.parse(saved).thickness ?? "18mm") : "18mm";
    } catch {
      return "18mm";
    }
  });
  const [boardNote, setBoardNote] = useState("");
  const [unit, setUnit] = useState<UnitType>("mm");
  const [boardL, setBoardL] = useState("2440");
  const [boardW, setBoardW] = useState("1220");
  const [stockBoards, setStockBoards] = useState<StockBoardRow[]>([
    { id: crypto.randomUUID(), length: "2440", width: "1220", qty: "1", unlimited: true },
  ]);
  const [kerf, setKerf] = useState(String(settings.saw_cut_mm ?? 3));
  const [edgeTape, setEdgeTape] = useState(String(settings.edge_tape_mm ?? 0));
  const [trim, setTrim] = useState(String(settings.edge_trim_mm ?? 0));
  const [minOffcutMm, setMinOffcutMm] = useState(String(settings.min_offcut_mm ?? 100));
  const [grainDirection, setGrainDirection] = useState<GrainDirection>("none");
  const [goal, setGoal] = useState<OptimizeGoal>("fewest_boards");
  const [layoutStyle, setLayoutStyle] = useState<LayoutStyle>("save_material");
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [edgeBandingNote, setEdgeBandingNote] = useState("");
  const [boardsSupplied, setBoardsSupplied] = useState("1");
  const [pricePerBoardNaira, setPricePerBoardNaira] = useState(() => {
    try {
      const saved = localStorage.getItem(LAST_BOARD_STORAGE_KEY);
      return saved ? (saved && JSON.parse(saved).pricePerBoardNaira ? String(JSON.parse(saved).pricePerBoardNaira) : "0") : "0";
    } catch {
      return "0";
    }
  });
  const [extraChargeNaira, setExtraChargeNaira] = useState("0");
  const [extraChargeNote, setExtraChargeNote] = useState("");
  const [availableOffcuts, setAvailableOffcuts] = useState<SavedOffcutRecord[]>([]);
  const [highlightedRow, setHighlightedRow] = useState<number | null>(null);
  const [undoStack, setUndoStack] = useState<PieceRowForm[][]>([]);
  const [calculating, setCalculating] = useState(false);
  const [printMode, setPrintMode] = useState<"none" | "sheets" | "labels">("none");
  const workerRef = useRef<Worker | null>(null);
  const workerReqId = useRef(0);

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
        if (job.price_per_board_kobo != null) {
          setPricePerBoardNaira(String(Math.round(job.price_per_board_kobo / 100)));
        }
        if (job.extra_charge_kobo != null) {
          setExtraChargeNaira(String(Math.round(job.extra_charge_kobo / 100)));
        }
        if (job.extra_charge_note) {
          setExtraChargeNote(job.extra_charge_note);
        }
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
    try {
      localStorage.setItem(
        LAST_BOARD_STORAGE_KEY,
        JSON.stringify({ boardName, boardColour, thickness, pricePerBoardNaira })
      );
    } catch {
      // ignore storage errors
    }
  }, [boardName, boardColour, thickness, pricePerBoardNaira]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const loadAvailableOffcuts = useCallback(async () => {
    if (!online) return;
    const { data } = await supabase
      .from("saved_offcuts")
      .select("id, board_name, board_colour, thickness, length_mm, width_mm, is_used")
      .eq("is_used", false);
    if (data) setAvailableOffcuts(data as SavedOffcutRecord[]);
  }, [online]);

  useEffect(() => {
    void loadAvailableOffcuts();
  }, [loadAvailableOffcuts]);

  const matchingOffcuts = useMemo(
    () => filterMatchingOffcuts(availableOffcuts, boardName, boardColour, thickness),
    [availableOffcuts, boardName, boardColour, thickness]
  );

  useEffect(() => {
    if (typeof Worker !== "undefined") {
      try {
        workerRef.current = new Worker(
          new URL("../workers/plannerWorker.ts", import.meta.url),
          { type: "module" }
        );
      } catch {
        workerRef.current = null;
      }
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const updateRows = (updater: (prev: PieceRowForm[]) => PieceRowForm[]) => {
    setRows((prev) => {
      setUndoStack((st) => [...st.slice(-19), prev]);
      return updater(prev);
    });
  };

  const handleUndo = () => {
    setUndoStack((st) => {
      if (st.length === 0) return st;
      const prev = st[st.length - 1];
      setRows(prev);
      return st.slice(0, -1);
    });
  };

  const handleReset = () => {
    setUndoStack((st) => [...st.slice(-19), rows]);
    setUnit("mm");
    setBoardL("2440");
    setBoardW("1220");
    setStockBoards([
      { id: crypto.randomUUID(), length: "2440", width: "1220", qty: "1", unlimited: true },
    ]);
    setKerf("3");
    setTrim("0");
    setEdgeTape("0");
    setGoal("fewest_boards");
    setGrainDirection("none");
    setRows([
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
    ]);
    setPlanResult(null);
    setError(null);
  };

  const handleUnitChange = (nextUnit: UnitType) => {
    const oldF = UNIT_FACTORS[unit];
    const newF = UNIT_FACTORS[nextUnit];
    const conv = (v: string) => {
      const n = parseFloat(v);
      return Number.isFinite(n) ? String(Math.round(((n * oldF) / newF) * 100) / 100) : v;
    };
    setBoardL(conv(boardL));
    setBoardW(conv(boardW));
    setStockBoards((prev) =>
      prev.map((sb) => ({ ...sb, length: conv(sb.length), width: conv(sb.width) }))
    );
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

  const buildPlannerOptions = (): PlannerOptions => {
    const sawKerfMm = kerf.trim() === "" ? 3 : toWholeMm(parseFloat(kerf), unit);
    const tapeDeductMm = Math.max(
      0,
      edgeTape.trim() === "" ? 0 : toWholeMm(parseFloat(edgeTape), unit)
    );
    const normalizedStock = stockBoards
      .map((sb) => ({
        boardL: toWholeMm(parseFloat(sb.length), unit),
        boardW: toWholeMm(parseFloat(sb.width), unit),
        qty: boardSource === "affiliate" && sb.unlimited ? null : Math.max(1, parseInt(sb.qty || "1", 10)),
      }))
      .filter((sb) => sb.boardL > 0 && sb.boardW > 0);
    const offcutStock = matchingOffcuts.map((o) => ({
      boardL: o.length_mm,
      boardW: o.width_mm,
      qty: o.quantity ?? 1,
      isOffcut: true,
      offcutId: o.id,
    }));
    const combinedStock = [...offcutStock, ...normalizedStock];
    const primaryL = normalizedStock[0]?.boardL ?? toWholeMm(parseFloat(boardL), unit);
    const primaryW = normalizedStock[0]?.boardW ?? toWholeMm(parseFloat(boardW), unit);

    return {
      boardL: primaryL,
      boardW: primaryW,
      stockBoards: combinedStock.length > 0 ? combinedStock : undefined,
      goal,
      layoutStyle,
      kerf: sawKerfMm,
      trim: trim.trim() === "" ? 0 : toWholeMm(parseFloat(trim), unit),
      minOffcutMm: Math.max(0, Math.round(Number(minOffcutMm) || 0)),
      timeLimitMs: 2800,
      pieces: rows.map((r) => {
        const deductL = (r.tapeLeft ? tapeDeductMm : 0) + (r.tapeRight ? tapeDeductMm : 0);
        const deductW = (r.tapeTop ? tapeDeductMm : 0) + (r.tapeBottom ? tapeDeductMm : 0);
        return {
          l: Math.max(1, toWholeMm(parseFloat(r.length), unit) - deductL),
          w: Math.max(1, toWholeMm(parseFloat(r.width), unit) - deductW),
          qty: Number(r.qty),
          grain: r.grain === "follow" ? grainDirection : r.grain,
          label: r.label.trim() || undefined,
        };
      }),
    };
  };

  const runPlannerAsync = async (): Promise<PlanResult> => {
    const opts = buildPlannerOptions();
    const w = workerRef.current;
    if (!w) {
      const syncRes = plan(opts);
      setPlanResult(syncRes);
      return syncRes;
    }
    setCalculating(true);
    const reqId = ++workerReqId.current;
    const res = await new Promise<PlanResult>((resolve) => {
      const onMessage = (ev: MessageEvent<{ requestId: number; result: PlanResult }>) => {
        if (ev.data.requestId === reqId) {
          w.removeEventListener("message", onMessage);
          resolve(ev.data.result);
        }
      };
      w.addEventListener("message", onMessage);
      w.postMessage({ requestId: reqId, options: opts });
    });
    setCalculating(false);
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
      const boardsCount = planResult?.ok ? planResult.boardsNeeded : 0;
      const perBoardKobo = nairaToKobo(Number(pricePerBoardNaira || "0"));
      const extraKobo = nairaToKobo(Number(extraChargeNaira || "0"));
      return calculateBoardPricingTotals(boardsCount, perBoardKobo, 0, extraKobo);
    } catch {
      return { boardsTotalKobo: 0, extraChargeKobo: 0, totalKobo: 0 };
    }
  }, [planResult, pricePerBoardNaira, extraChargeNaira]);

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
    const perBoardNum = Number(pricePerBoardNaira);
    if (pricePerBoardNaira.trim() === "" || !Number.isFinite(perBoardNum) || perBoardNum < 0) {
      setError("Enter a valid whole Naira price per board.");
      return;
    }
    const extraNum = extraChargeNaira.trim() === "" ? 0 : Number(extraChargeNaira);
    if (!Number.isFinite(extraNum) || extraNum < 0) {
      setError("Extra charge must be zero or a positive whole Naira amount.");
      return;
    }
    const pricePerBoardKobo = nairaToKobo(perBoardNum);
    const extraChargeKobo = nairaToKobo(extraNum);

    const res = await runPlannerAsync();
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
          unit_price_kobo: 0,
          tape_top: r.tapeTop,
          tape_bottom: r.tapeBottom,
          tape_left: r.tapeLeft,
          tape_right: r.tapeRight,
          grain_direction: r.grain === "follow" ? grainDirection : r.grain,
        })),
        boards: res.boards.map((b) => ({ ...b, placements: b.pieces })),
        planJson: {
          strategy: res.strategy,
          minBoardsByArea: res.minBoardsByArea,
          pricingMode: "per_board",
          pricePerBoardKobo,
        },
        syncStatus: "not_synced",
        createdAt: new Date().toISOString(),
      });
      setSaving(false);
      navigate("/jobs");
      return;
    }

    const mappedPieces = rows.map((r, i) => ({
      piece_letter: pieceIndexToLetter(i),
      label: r.label.trim(),
      length_mm: toWholeMm(parseFloat(r.length), unit),
      width_mm: toWholeMm(parseFloat(r.width), unit),
      quantity: Number(r.qty),
      unit_price_kobo: 0,
      tape_top: r.tapeTop,
      tape_bottom: r.tapeBottom,
      tape_left: r.tapeLeft,
      tape_right: r.tapeRight,
      grain_direction: r.grain === "follow" ? grainDirection : r.grain,
    }));
    const mappedBoards = res.boards.map((b) => ({ ...b, placements: b.pieces }));
    const planJsonPayload = {
      strategy: res.strategy,
      minBoardsByArea: res.minBoardsByArea,
      pricingMode: "per_board",
      pricePerBoardKobo,
      extraChargeKobo,
      extraChargeNote: extraChargeNote.trim(),
      boardsTotalKobo: res.boardsNeeded * pricePerBoardKobo,
    };

    if (editJobId) {
      const baseUpdateArgs = {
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
        p_pieces: mappedPieces,
        p_boards: mappedBoards,
        p_plan_json: planJsonPayload,
        p_grain_direction: grainDirection,
        p_edge_banding_note: edgeBandingNote.trim(),
        p_min_offcut_mm: Math.max(0, Math.round(Number(minOffcutMm) || 0)),
      };
      let { data: updData, error: updErr } = await supabase.rpc("update_cutting_job", {
        ...baseUpdateArgs,
        p_price_per_board_kobo: pricePerBoardKobo,
        p_extra_charge_kobo: extraChargeKobo,
        p_extra_charge_note: extraChargeNote.trim(),
      });
      if (updErr && updErr.code === "PGRST202") {
        ({ data: updData, error: updErr } = await supabase.rpc("update_cutting_job", {
          ...baseUpdateArgs,
          p_price_per_board_kobo: pricePerBoardKobo,
        }));
      }
      if (updErr && updErr.code === "PGRST202") {
        ({ data: updData, error: updErr } = await supabase.rpc("update_cutting_job", baseUpdateArgs));
      }
      setSaving(false);
      if (updErr || !updData?.job_id) {
        setError(updErr?.message ?? "Failed to update cutting job.");
        return;
      }
      navigate(`/jobs/${editJobId}`);
      return;
    }

    const baseCreateArgs = {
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
      p_pieces: mappedPieces,
      p_boards: mappedBoards,
      p_plan_json: planJsonPayload,
      p_grain_direction: grainDirection,
      p_edge_banding_note: edgeBandingNote.trim(),
      p_min_offcut_mm: Math.max(0, Math.round(Number(minOffcutMm) || 0)),
    };
    let { data, error: rpcErr } = await supabase.rpc("create_cutting_job", {
      ...baseCreateArgs,
      p_price_per_board_kobo: pricePerBoardKobo,
      p_extra_charge_kobo: extraChargeKobo,
      p_extra_charge_note: extraChargeNote.trim(),
    });
    if (rpcErr && rpcErr.code === "PGRST202") {
      ({ data, error: rpcErr } = await supabase.rpc("create_cutting_job", {
        ...baseCreateArgs,
        p_price_per_board_kobo: pricePerBoardKobo,
      }));
    }
    if (rpcErr && rpcErr.code === "PGRST202") {
      ({ data, error: rpcErr } = await supabase.rpc("create_cutting_job", baseCreateArgs));
    }
    setSaving(false);

    if (rpcErr || !data?.job_id) {
      setError(rpcErr?.message ?? "Failed to save cutting job.");
      return;
    }

    const savedJobId = data.job_id as string;
    if (res.usedOffcutIds.length > 0) {
      await supabase.rpc("mark_offcuts_used", {
        p_offcut_ids: res.usedOffcutIds,
        p_used_in_job_id: savedJobId,
      });
    }

    navigate(`/jobs/${savedJobId}`);
  };

  const pastePreview = useMemo(() => parsePastedPieceList(pasteText), [pasteText]);

  const handleApplyPasted = () => {
    if (pastePreview.parsed.length === 0) return;
    updateRows((prev) => [
      ...prev.filter((r) => r.length.trim() !== "" || r.width.trim() !== ""),
      ...pastePreview.parsed.map((item) => ({
        id: crypto.randomUUID(),
        label: item.label ?? "",
        length: String(item.length),
        width: String(item.width),
        qty: String(item.qty),
        priceNaira: "",
        tapeTop: false,
        tapeBottom: false,
        tapeLeft: false,
        tapeRight: false,
        grain: "follow" as const,
      })),
    ]);
    setPasteText("");
    setShowPasteBox(false);
  };

  const handleDeleteSavedOffcut = async (offcutId: string) => {
    const { error: delErr } = await supabase.rpc("delete_saved_offcut", {
      p_offcut_id: offcutId,
    });
    if (delErr) {
      setError(delErr.message);
    } else {
      setAvailableOffcuts((prev) => prev.filter((o) => o.id !== offcutId));
    }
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
            <h2 className="text-base font-bold text-[#151922]">2. Board &amp; Stock Sizes</h2>
            <datalist id="board-name-list">
              {BOARD_NAME_OPTIONS.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <datalist id="board-colour-list">
              {BOARD_COLOUR_OPTIONS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#5A6475]">Board Name *</label>
                <input
                  list="board-name-list"
                  aria-label="Board Name"
                  value={boardName}
                  onChange={(e) => setBoardName(e.target.value)}
                  placeholder="e.g. MDF, HDF"
                  className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#5A6475]">Colour *</label>
                <input
                  list="board-colour-list"
                  aria-label="Colour"
                  value={boardColour}
                  onChange={(e) => setBoardColour(e.target.value)}
                  placeholder="e.g. White, Wenge"
                  className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                />
              </div>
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
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#5A6475]">Boards From</label>
                <select
                  value={boardSource}
                  onChange={(e) => {
                    const src = e.target.value as BoardSource;
                    setBoardSource(src);
                    setStockBoards((prev) =>
                      prev.map((sb) => ({ ...sb, unlimited: src === "affiliate" }))
                    );
                  }}
                  className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                >
                  <option value="affiliate">Starlight De Price (Affiliate)</option>
                  <option value="own">Customer&apos;s Own Boards</option>
                </select>
              </div>
              <Input
                label="Price per Board (₦) *"
                type="number"
                min="0"
                value={pricePerBoardNaira}
                onChange={(e) => setPricePerBoardNaira(e.target.value)}
              />
              {boardSource === "own" ? (
                <Input
                  label="Total Boards Brought"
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

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Extra Charges (₦) (optional)"
                type="number"
                min="0"
                value={extraChargeNaira}
                onChange={(e) => setExtraChargeNaira(e.target.value)}
              />
              <Input
                label="Extra Charge Reason (optional)"
                placeholder="e.g. Delivery, rush fee, tape"
                value={extraChargeNote}
                onChange={(e) => setExtraChargeNote(e.target.value)}
              />
            </div>

            {/* Multiple Stock Board Sizes */}
            <div className="space-y-2 rounded-lg border border-[#DFE3EA] bg-[#FAFBFD] p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#151922]">
                  Available Board Sizes ({unit})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setStockBoards((prev) => [
                      ...prev,
                      {
                        id: crypto.randomUUID(),
                        length: formatFromMm(2440, unit),
                        width: formatFromMm(1220, unit),
                        qty: "1",
                        unlimited: boardSource === "affiliate",
                      },
                    ])
                  }
                  className="text-xs font-semibold text-[#0F62FE] hover:underline cursor-pointer"
                >
                  + Add Board Size
                </button>
              </div>
              {stockBoards.map((sb, idx) => (
                <div key={sb.id} className="grid grid-cols-12 items-end gap-2">
                  <div className="col-span-4">
                    <Input
                      label={idx === 0 ? `Length (${unit})` : undefined}
                      type="number"
                      step="any"
                      value={sb.length}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (idx === 0) setBoardL(val);
                        setStockBoards((prev) =>
                          prev.map((x) => (x.id === sb.id ? { ...x, length: val } : x))
                        );
                      }}
                    />
                  </div>
                  <div className="col-span-4">
                    <Input
                      label={idx === 0 ? `Width (${unit})` : undefined}
                      type="number"
                      step="any"
                      value={sb.width}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (idx === 0) setBoardW(val);
                        setStockBoards((prev) =>
                          prev.map((x) => (x.id === sb.id ? { ...x, width: val } : x))
                        );
                      }}
                    />
                  </div>
                  <div className="col-span-3">
                    {boardSource === "affiliate" && sb.unlimited ? (
                      <div className="flex min-h-12 items-center justify-center rounded-lg border border-[#DFE3EA] bg-white px-2 text-xs font-semibold text-[#5A6475]">
                        Unlimited
                      </div>
                    ) : (
                      <Input
                        label={idx === 0 ? "Qty" : undefined}
                        type="number"
                        min="1"
                        value={sb.qty}
                        onChange={(e) =>
                          setStockBoards((prev) =>
                            prev.map((x) => (x.id === sb.id ? { ...x, qty: e.target.value } : x))
                          )
                        }
                      />
                    )}
                  </div>
                  <div className="col-span-1 flex justify-end pb-2">
                    {stockBoards.length > 1 ? (
                      <button
                        type="button"
                        aria-label="Remove board size"
                        onClick={() =>
                          setStockBoards((prev) => prev.filter((x) => x.id !== sb.id))
                        }
                        className="text-[#991B1B] hover:opacity-80 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {matchingOffcuts.length > 0 ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
                <div className="font-bold">
                  {matchingOffcuts.length} saved offcut(s) match {boardName} • {boardColour} • {thickness} (used first automatically):
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {matchingOffcuts.map((oc) => (
                    <span
                      key={oc.id}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-2 py-0.5 font-mono-tabular font-semibold"
                    >
                      {formatFromMm(oc.length_mm, unit)} × {formatFromMm(oc.width_mm, unit)} {unit}
                      {staff?.role === "manager" ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteSavedOffcut(oc.id)}
                          title="Delete offcut (Manager only)"
                          className="text-red-600 hover:text-red-800 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Collapsible More Options */}
            <div className="border-t border-[#DFE3EA] pt-2">
              <button
                type="button"
                onClick={() => setShowMoreOptions((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-bold text-[#0F62FE] cursor-pointer"
              >
                <span>More options (Goal, Saw cut, Trim, Edge banding)</span>
                {showMoreOptions ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showMoreOptions ? (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-[#5A6475]">Layout Style</label>
                      <select
                        aria-label="Layout Style"
                        value={layoutStyle}
                        onChange={(e) => setLayoutStyle(e.target.value as LayoutStyle)}
                        className="min-h-11 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                      >
                        <option value="save_material">Save material (Default)</option>
                        <option value="neat_rows">Neat rows (Grouped tidy rows)</option>
                      </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-[#5A6475]">Optimization Goal</label>
                      <select
                        aria-label="Optimization Goal"
                        value={goal}
                        onChange={(e) => setGoal(e.target.value as OptimizeGoal)}
                        className="min-h-11 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                      >
                        <option value="fewest_boards">Fewest boards (Default)</option>
                        <option value="least_waste">Least waste</option>
                        <option value="fewest_cuts">Fewest cuts</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Input label={`Saw Cut / Kerf (${unit})`} type="number" step="any" value={kerf} onChange={(e) => setKerf(e.target.value)} />
                    <Input label={`Edge Trim (${unit})`} type="number" step="any" value={trim} onChange={(e) => setTrim(e.target.value)} />
                    <Input label={`Tape Thickness Deduct (${unit})`} type="number" step="any" min="0" value={edgeTape} onChange={(e) => setEdgeTape(e.target.value)} />
                    <Input label="Min Usable Offcut (mm)" type="number" min="0" value={minOffcutMm} onChange={(e) => setMinOffcutMm(e.target.value)} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label="Edge Banding Type / Colour"
                      placeholder="e.g. 2mm PVC White"
                      value={edgeBandingNote}
                      onChange={(e) => setEdgeBandingNote(e.target.value)}
                    />
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-[#5A6475]">Grain</label>
                      <select
                        aria-label="Grain Direction"
                        value={grainDirection}
                        onChange={(e) => setGrainDirection(e.target.value as GrainDirection)}
                        className="min-h-11 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                      >
                        <option value="none">No grain (Rotate 90°)</option>
                        <option value="along_length">Along Length</option>
                        <option value="along_width">Along Width</option>
                      </select>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </Card>

          {/* Pieces */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#151922]">3. Pieces Wanted ({unit})</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  className="inline-flex items-center gap-1 rounded border border-[#DFE3EA] bg-white px-2 py-1 text-xs font-semibold text-[#151922] disabled:opacity-40 cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Undo
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1 rounded border border-[#DFE3EA] bg-white px-2 py-1 text-xs font-semibold text-[#5A6475] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </button>
                <button
                  type="button"
                  onClick={() => setShowPasteBox((v) => !v)}
                  className="inline-flex items-center gap-1 rounded border border-[#0F62FE]/40 bg-[#EDF4FF] px-2 py-1 text-xs font-semibold text-[#0F62FE] cursor-pointer"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" /> Paste a list
                </button>
              </div>
            </div>

            {showPasteBox ? (
              <div className="space-y-2 rounded-lg border border-[#0F62FE]/30 bg-[#EDF4FF]/50 p-3 text-xs">
                <div className="font-semibold text-[#151922]">
                  Paste piece sizes (one per line: e.g. <code>400x400 12</code>, <code>400 * 400 qty 12</code>, <code>400 400 12</code>):
                </div>
                <textarea
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={"400x400 12\n300 * 500 qty 4\n600 400 2 Door"}
                  className="w-full rounded-lg border border-[#DFE3EA] bg-white p-2 font-mono-tabular text-xs"
                />
                {pastePreview.parsed.length > 0 ? (
                  <div className="text-emerald-800">
                    Understood {pastePreview.parsed.length} line(s):{" "}
                    {pastePreview.parsed
                      .slice(0, 4)
                      .map((p) => `${p.length}×${p.width} (${p.qty})`)
                      .join(", ")}
                    {pastePreview.parsed.length > 4 ? "..." : ""}
                  </div>
                ) : null}
                {pastePreview.errors.length > 0 ? (
                  <div className="rounded border border-red-200 bg-red-50 p-2 text-red-800">
                    <strong>Could not read {pastePreview.errors.length} line(s):</strong>
                    <ul className="mt-1 list-disc pl-4">
                      {pastePreview.errors.map((err) => (
                        <li key={err.lineNumber}>
                          Line {err.lineNumber}: &ldquo;{err.raw}&rdquo; — {err.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="flex justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setShowPasteBox(false)}>
                    Close
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={pastePreview.parsed.length === 0}
                    onClick={handleApplyPasted}
                  >
                    Add {pastePreview.parsed.length} Line(s)
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between text-xs text-[#5A6475]">
              <span>Tip: Press Enter or Tab on Qty on the last row to add a new row.</span>
              <span className="font-mono-tabular text-sm font-bold text-[#0F62FE]">
                {planResult?.ok
                  ? `${planResult.boardsNeeded} × ${formatNairaFromKobo(nairaToKobo(Number(pricePerBoardNaira || "0")))}${totals.extraChargeKobo > 0 ? ` + ${formatNairaFromKobo(totals.extraChargeKobo)}` : ""} = ${formatNairaFromKobo(totals.totalKobo)}`
                  : `${formatNairaFromKobo(nairaToKobo(Number(pricePerBoardNaira || "0")))} / board${nairaToKobo(Number(extraChargeNaira || "0")) > 0 ? ` + ${formatNairaFromKobo(nairaToKobo(Number(extraChargeNaira || "0")))} extra` : ""}`}
              </span>
            </div>

            <div className="space-y-2.5">
              {rows.map((r, i) => {
                const isLastRow = i === rows.length - 1;
                const isHighlighted = highlightedRow === i;
                const addEmptyRow = () =>
                  updateRows((prev) => [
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
                  ]);
                return (
                  <div
                    key={r.id}
                    onClick={() => setHighlightedRow(isHighlighted ? null : i)}
                    className={`space-y-2 rounded-lg border p-3 transition-colors ${
                      isHighlighted
                        ? "border-[#0F62FE] bg-[#EDF4FF]/60"
                        : "border-[#DFE3EA] bg-[#FAFBFD]"
                    }`}
                  >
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
                          onClick={(e) => {
                            e.stopPropagation();
                            updateRows((prev) => prev.filter((x) => x.id !== r.id));
                          }}
                          className="text-xs font-medium text-[#991B1B] hover:underline cursor-pointer"
                        >
                          <Trash2 className="inline h-3.5 w-3.5" /> Remove
                        </button>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Input
                        label="Name (opt)"
                        placeholder="e.g. Door"
                        value={r.label}
                        onChange={(e) =>
                          updateRows((p) =>
                            p.map((x) => (x.id === r.id ? { ...x, label: e.target.value } : x))
                          )
                        }
                      />
                      <Input
                        label="Length"
                        type="number"
                        step="any"
                        value={r.length}
                        onChange={(e) =>
                          updateRows((p) =>
                            p.map((x) => (x.id === r.id ? { ...x, length: e.target.value } : x))
                          )
                        }
                      />
                      <Input
                        label="Width"
                        type="number"
                        step="any"
                        value={r.width}
                        onChange={(e) =>
                          updateRows((p) =>
                            p.map((x) => (x.id === r.id ? { ...x, width: e.target.value } : x))
                          )
                        }
                      />
                      <Input
                        label="Qty"
                        type="number"
                        min="1"
                        value={r.qty}
                        onKeyDown={(e) => {
                          if (isLastRow && (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey))) {
                            addEmptyRow();
                          }
                        }}
                        onChange={(e) =>
                          updateRows((p) =>
                            p.map((x) => (x.id === r.id ? { ...x, qty: e.target.value } : x))
                          )
                        }
                      />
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
                          updateRows((p) => p.map((x) => (x.id === r.id ? { ...x, ...next } : x)))
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  updateRows((prev) => [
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
              <Button
                type="button"
                variant="outline"
                disabled={calculating}
                onClick={() => void runPlannerAsync()}
              >
                <Zap className="h-4 w-4" />
                Quick Calculate
              </Button>
            </div>

            <Button
              type="button"
              className="w-full"
              size="lg"
              disabled={calculating}
              onClick={() => void runPlannerAsync()}
            >
              {calculating ? "Calculating..." : "Calculate"}
            </Button>

            <Button
              className="w-full"
              size="lg"
              variant="secondary"
              disabled={saving || calculating}
              onClick={() => void handleSaveQuote()}
            >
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
        <div id="results-panel" className="space-y-4 lg:col-span-7">
          {!planResult ? (
            <Card className="py-12 text-center text-sm text-[#5A6475]">
              Tap <strong>Calculate</strong> or <strong>Quick Calculate</strong> to see the boards needed, waste, and cutting diagrams.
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
              {/* Plain-words summary first */}
              <Card className="border-[#0F62FE]/30 bg-[#EDF4FF]">
                <div className="text-lg font-bold text-[#151922]">
                  You need {planResult.boardsNeeded} board{planResult.boardsNeeded === 1 ? "" : "s"}.{" "}
                  {planResult.totalPieces} piece{planResult.totalPieces === 1 ? "" : "s"}.{" "}
                  {planResult.wastePct}% waste.
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#5A6475]">
                  <span>{planResult.totalCuts} straight cuts</span>
                  <span>• Strategy: {planResult.strategy}</span>
                  {edgeBandingMeters > 0 ? <span>• Edge banding: {edgeBandingMeters} m</span> : null}
                  {planResult.usedOffcutIds.length > 0 ? (
                    <span className="font-semibold text-emerald-700">
                      • Reused {planResult.usedOffcutIds.length} saved offcut(s)
                    </span>
                  ) : null}
                </div>
                {planResult.layoutStyle === "neat_rows" &&
                planResult.saveMaterialBoardsNeeded !== undefined &&
                planResult.boardsNeeded > planResult.saveMaterialBoardsNeeded ? (
                  <div className="mt-2 rounded bg-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-900">
                    Neat rows needs {planResult.boardsNeeded} board(s) —{" "}
                    {planResult.boardsNeeded - planResult.saveMaterialBoardsNeeded} more than Save material (
                    {planResult.saveMaterialBoardsNeeded} board(s)).
                  </div>
                ) : null}
                {planResult.timedOut ? (
                  <div className="mt-2 rounded bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
                    Time limit reached — showing the best plan found so far.
                  </div>
                ) : null}
              </Card>

              {suppliedCount !== null && suppliedCount < planResult.boardsNeeded ? (
                <Card className="border-[#FDE68A] bg-[#FFFBEB] text-xs font-medium text-[#92400E]">
                  <strong>Not enough boards:</strong> Customer supplied {suppliedCount}, but{" "}
                  {planResult.boardsNeeded} needed ({planResult.boardsNeeded - suppliedCount} more
                  needed — extra boards are bought from Starlight De Price on a separate receipt).
                </Card>
              ) : null}

              {/* Action bar */}
              <Card className="no-print flex flex-wrap items-center justify-between gap-2 bg-white text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void shareOrDownloadElementPdf("results-panel", "cutting-plan.pdf", "Cutting Plan")}
                  >
                    <Download className="h-3.5 w-3.5" /> Download PDF
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPrintMode("sheets");
                      setTimeout(() => window.print(), 100);
                    }}
                  >
                    <Printer className="h-3.5 w-3.5" /> Print Cutting Sheets
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPrintMode("labels");
                      setTimeout(() => window.print(), 100);
                    }}
                  >
                    <Tag className="h-3.5 w-3.5" /> Print Labels
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      document
                        .getElementById("selection-panel")
                        ?.scrollIntoView({ behavior: "smooth" })
                    }
                    className="rounded-md border border-[#DFE3EA] bg-[#FAFBFD] px-2.5 py-1 font-semibold text-[#0F62FE] cursor-pointer"
                  >
                    ← Edit Pieces
                  </button>
                  {groupBoardsByLayout(planResult.boards).length < planResult.boards.length ? (
                    <button
                      type="button"
                      onClick={() => setGroupIdentical((v) => !v)}
                      className="rounded-md border border-[#DFE3EA] bg-[#FAFBFD] px-2.5 py-1 font-semibold text-[#0F62FE] cursor-pointer"
                    >
                      {groupIdentical ? "Expand Boards" : "Group Identical"}
                    </button>
                  ) : null}
                </div>
              </Card>

              {printMode === "labels" ? (
                <Card className="space-y-2 border-[#0F62FE]/30">
                  <div className="no-print flex items-center justify-between">
                    <span className="text-xs font-bold text-[#151922]">Sticker Labels Preview</span>
                    <button
                      type="button"
                      onClick={() => setPrintMode("none")}
                      className="text-xs font-semibold text-[#0F62FE] cursor-pointer"
                    >
                      Hide Labels
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {rows.flatMap((r, ri) =>
                      Array.from({ length: Math.max(1, Number(r.qty) || 1) }, (_, idx) => (
                        <div
                          key={`${r.id}-${idx}`}
                          className="rounded border border-dashed border-[#94A3B8] p-2 text-xs"
                        >
                          <div className="font-bold">
                            {pieceIndexToLetter(ri)}
                            {idx + 1}
                            {r.label.trim() ? ` • ${r.label.trim()}` : ""}
                          </div>
                          <div className="font-mono-tabular font-semibold">
                            {r.length} × {r.width} {unit}
                          </div>
                          <div className="text-[10px] text-[#5A6475]">
                            {boardName} ({boardColour})
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </Card>
              ) : null}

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
              ).map(({ board: b, boardIndex, title }) => {
                const groupedCuts = groupIdenticalCuts(b.cuts);
                return (
                  <Card key={boardIndex} className="page-break-after space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-bold text-[#151922]">
                        {title} — {formatFromMm(b.boardL, unit)} × {formatFromMm(b.boardW, unit)} {unit}
                        {b.isOffcut ? (
                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            Saved Offcut
                          </span>
                        ) : null}
                      </h3>
                      <span className="text-xs text-[#5A6475]">
                        {b.cuts.length} cuts • {b.offcuts.length} usable offcut(s) ≥ {minOffcutMm || 0}mm
                      </span>
                    </div>
                    <BoardDiagramSvg
                      boardIndex={boardIndex}
                      boardL={b.boardL}
                      boardW={b.boardW}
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
                      pieceLabels={rows.map((r) => r.label)}
                      highlightedRow={highlightedRow}
                      onSelectPiece={(rowIdx) =>
                        setHighlightedRow((prev) => (prev === rowIdx ? null : rowIdx))
                      }
                      grainDirection={grainDirection}
                    />
                    {groupedCuts.length > 0 ? (
                      <div className="text-xs text-[#5A6475]">
                        <strong>Cutting Order:</strong>{" "}
                        {groupedCuts
                          .map((g) => {
                            const pos = formatFromMm(planResult.trim + g.pos, unit);
                            const label = `${g.dir === "V" ? "V" : "H"} @ ${pos}${unit}`;
                            return g.count > 1 ? `${label} (Repeat ×${g.count})` : label;
                          })
                          .join(" → ")}
                      </div>
                    ) : null}
                    {b.offcuts.length > 0 ? (
                      <div className="text-xs text-[#5A6475]">
                        <strong>Reusable offcuts:</strong>{" "}
                        {b.offcuts
                          .map((o) => `${formatFromMm(o.w, unit)} × ${formatFromMm(o.h, unit)} ${unit}`)
                          .join(" • ")}
                      </div>
                    ) : null}
                  </Card>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
