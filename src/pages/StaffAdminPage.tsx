import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import type { StaffProfile, StaffRole } from "@/types/database";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";

export function StaffAdminPage() {
  const { staff, settings, refreshSettings } = useAuth();
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [companyName, setCompanyName] = useState(settings.company_name);
  const [companyAddress, setCompanyAddress] = useState(settings.company_address);
  const [companyPhone, setCompanyPhone] = useState(settings.company_phone);
  const [receiptFooter, setReceiptFooter] = useState(settings.receipt_footer);
  const [prefix, setPrefix] = useState(settings.receipt_prefix);
  const [sawCutMm, setSawCutMm] = useState(String(settings.saw_cut_mm));
  const [edgeTapeMm, setEdgeTapeMm] = useState(String(settings.edge_tape_mm ?? 0));
  const [minOffcutMm, setMinOffcutMm] = useState(String(settings.min_offcut_mm ?? 100));
  const [chargeMode, setChargeMode] = useState(settings.cutting_charge_mode);
  const [chargeNaira, setChargeNaira] = useState(String(Math.round(settings.cutting_charge_kobo / 100)));
  const [printOfficeCopy, setPrintOfficeCopy] = useState(settings.print_office_copy);

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<StaffRole>("secretary");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from("staff")
      .select("*")
      .order("created_at", { ascending: true });
    if (err) setError(err.message);
    else setStaffList((data as StaffProfile[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (staff?.role !== "manager") {
    return <ErrorState message="Forbidden: only Manager can access Staff & Settings." />;
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const { error: upErr } = await supabase
      .from("settings")
      .update({
        company_name: companyName.trim() || "KUNAMCROL MULTIBIZ ENTERPRISES",
        company_address: companyAddress.trim(),
        company_phone: companyPhone.trim(),
        receipt_footer: receiptFooter.trim(),
        receipt_prefix: prefix.trim() || "K-",
        saw_cut_mm: Math.max(0, Math.round(Number(sawCutMm) || 0)),
        edge_tape_mm: Math.max(0, Math.round(Number(edgeTapeMm) || 0)),
        min_offcut_mm: Math.max(0, Math.round(Number(minOffcutMm) || 0)),
        cutting_charge_mode: chargeMode,
        cutting_charge_kobo: Math.max(0, Math.round(Number(chargeNaira) || 0)) * 100,
        print_office_copy: printOfficeCopy,
        updated_at: new Date().toISOString(),
      })
      .eq("id", true);
    if (upErr) {
      setMsg(upErr.message);
      return;
    }
    await refreshSettings();
    setMsg("Settings saved.");
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (newName.trim().length < 2 || !newEmail.includes("@")) {
      setMsg("Enter valid staff name and email.");
      return;
    }
    const { error: insErr } = await supabase.from("staff").insert({
      full_name: newName.trim(),
      email: newEmail.trim().toLowerCase(),
      role: newRole,
      is_active: true,
    });
    if (insErr) {
      setMsg(insErr.message);
      return;
    }
    setNewName("");
    setNewEmail("");
    setMsg("Staff record added. Link their Supabase Auth account to enable sign-in.");
    await load();
  };

  const toggleActive = async (s: StaffProfile) => {
    await supabase.from("staff").update({ is_active: !s.is_active }).eq("id", s.id);
    await load();
  };

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold text-[#151922]">Staff &amp; Settings (Manager Only)</h1>

      {msg ? (
        <div className="rounded-lg bg-[#EDF4FF] p-3 text-sm font-medium text-[#0F62FE]">
          {msg}
        </div>
      ) : null}

      <Card className="space-y-4">
        <h2 className="text-base font-bold text-[#151922]">Cutting &amp; Receipt Settings</h2>
        <form onSubmit={(e) => void handleSaveSettings(e)} className="grid gap-3 sm:grid-cols-3 sm:items-end">
          <Input label="Company Name" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
          <Input label="Company Address" value={companyAddress} onChange={(e) => setCompanyAddress(e.target.value)} />
          <Input label="Company Phone" value={companyPhone} onChange={(e) => setCompanyPhone(e.target.value)} />
          <Input
            label="Receipt Number Prefix"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
          />
          <Input
            label="Default Saw Cut Width (mm)"
            type="number"
            min="0"
            value={sawCutMm}
            onChange={(e) => setSawCutMm(e.target.value)}
          />
          <Input
            label="Default Edge Tape Space (mm)"
            type="number"
            min="0"
            value={edgeTapeMm}
            onChange={(e) => setEdgeTapeMm(e.target.value)}
          />
          <Input
            label="Min Usable Offcut (mm)"
            type="number"
            min="0"
            value={minOffcutMm}
            onChange={(e) => setMinOffcutMm(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[#5A6475]">Cutting Charge Mode</label>
            <select
              value={chargeMode}
              onChange={(e) => setChargeMode(e.target.value as "none" | "per_cut" | "per_piece")}
              className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
            >
              <option value="none">Off</option>
              <option value="per_cut">Per Cut</option>
              <option value="per_piece">Per Piece</option>
            </select>
          </div>
          <Input
            label="Cutting Charge (₦)"
            type="number"
            min="0"
            value={chargeNaira}
            onChange={(e) => setChargeNaira(e.target.value)}
          />
          <Input label="Receipt Footer" value={receiptFooter} onChange={(e) => setReceiptFooter(e.target.value)} />
          <label className="flex min-h-12 items-center gap-2 rounded-lg border border-[#DFE3EA] px-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={printOfficeCopy}
              onChange={(e) => setPrintOfficeCopy(e.target.checked)}
            />
            <span>Print an office copy</span>
          </label>
          <Button type="submit">Save Settings</Button>
        </form>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-base font-bold text-[#151922]">Staff Accounts</h2>
        <form onSubmit={(e) => void handleAddStaff(e)} className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <Input
            label="Full Name"
            placeholder="Blessing Okafor"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <Input
            label="Email"
            type="email"
            placeholder="staff@kunamcrol.ng"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[#5A6475]">Role</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as StaffRole)}
              className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
            >
              <option value="secretary">Secretary / Accountant</option>
              <option value="manager">Manager</option>
            </select>
          </div>
          <Button type="submit">Add Staff</Button>
        </form>

        {loading ? (
          <LoadingState message="Loading staff..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : (
          <div className="space-y-2">
            {staffList.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE3EA] p-3"
              >
                <div>
                  <div className="font-semibold text-[#151922]">{s.full_name}</div>
                  <div className="text-xs text-[#5A6475]">{s.email}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge
                    label={s.role === "manager" ? "Manager" : "Secretary/Accountant"}
                    tone="accent"
                  />
                  <StatusBadge
                    label={s.is_active ? "Active" : "Inactive"}
                    tone={s.is_active ? "success" : "danger"}
                  />
                  {s.id !== staff.id ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void toggleActive(s)}
                    >
                      {s.is_active ? "Deactivate" : "Activate"}
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
