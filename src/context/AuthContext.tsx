import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { AppSettings, StaffProfile } from "@/types/database";

interface AuthContextValue {
  staff: StaffProfile | null;
  settings: AppSettings;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const DEFAULT_SETTINGS: AppSettings = {
  company_name: "KUNAMCROL MULTIBIZ ENTERPRISES",
  company_address: "",
  company_phone: "",
  receipt_prefix: "K-",
  saw_cut_mm: 3,
  edge_tape_mm: 0,
  edge_trim_mm: 0,
  min_offcut_mm: 100,
  cutting_charge_mode: "none",
  cutting_charge_kobo: 0,
  print_office_copy: false,
  receipt_footer: "Thank you for choosing KUNAMCROL MULTIBIZ ENTERPRISES.",
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const refreshSettings = useCallback(async () => {
    const { data } = await supabase.from("settings").select("*").eq("id", true).maybeSingle();
    if (data) {
      setSettings(data as AppSettings);
    }
  }, []);

  const loadProfile = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setStaff(null);
      setLoading(false);
      return;
    }

    const { data, error } = await supabase.rpc("get_my_staff_profile");
    if (error || !data) {
      setStaff(null);
    } else {
      setStaff(data as StaffProfile);
      await refreshSettings();
    }
    setLoading(false);
  }, [refreshSettings]);

  useEffect(() => {
    void loadProfile();
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      void loadProfile();
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const signIn = async (email: string, password: string): Promise<string | null> => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) return error.message;
    await loadProfile();
    return null;
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setStaff(null);
  };

  return (
    <AuthContext.Provider
      value={{ staff, settings, loading, signIn, signOut, refreshSettings }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
