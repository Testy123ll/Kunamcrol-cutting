import React, { useCallback, useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import type { Customer } from "@/types/database";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export function CustomersPage() {
  const { staff } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from("customers")
      .select("*")
      .order("created_at", { ascending: false });
    if (err) setError(err.message);
    else setCustomers((data as Customer[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (fullName.trim().length < 2) {
      setFeedback("Customer name is required.");
      return;
    }
    if (phone.trim().length > 0 && phone.trim().length < 7) {
      setFeedback("Enter a valid phone number or leave it blank.");
      return;
    }
    setSaving(true);
    const { error: insErr } = await supabase.from("customers").insert({
      full_name: fullName.trim(),
      phone: phone.trim(),
      notes: notes.trim(),
      created_by: staff?.id ?? null,
    });
    setSaving(false);
    if (insErr) {
      setFeedback(insErr.message);
      return;
    }
    setFullName("");
    setPhone("");
    setNotes("");
    await load();
  };

  const filtered = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.full_name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#151922]">Customers</h1>
        <p className="text-sm text-[#5A6475]">
          Customer name is required for every cutting job; phone number is optional.
        </p>
      </div>

      <Card>
        <form onSubmit={(e) => void handleCreate(e)} className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <Input
            label="Customer Name *"
            placeholder="e.g. Adebayo Furnitures"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <Input
            label="Phone Number (optional)"
            placeholder="e.g. 0803 555 0142"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          <Input
            label="Notes (Optional)"
            placeholder="Optional note"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button type="submit" disabled={saving}>
            <UserPlus className="h-4 w-4" />
            {saving ? "Saving..." : "Add Customer"}
          </Button>
        </form>
        {feedback ? (
          <p className="mt-2 text-xs font-medium text-[#991B1B]">{feedback}</p>
        ) : null}
      </Card>

      <Input
        placeholder="Search customers by name or phone..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {loading ? (
        <LoadingState message="Loading customers..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No customers found"
          description="Add a customer above to get started."
        />
      ) : (
        <div className="space-y-2">
          {filtered.map((c) => (
            <Card key={c.id} className="flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[#151922]">{c.full_name}</div>
                <div className="font-mono-tabular text-xs text-[#5A6475]">
                  {c.phone}
                  {c.notes ? ` • ${c.notes}` : ""}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
