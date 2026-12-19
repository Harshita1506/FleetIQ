"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";

export default function AdminPage() {
  const { isAdmin } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([
      apiFetch<{ users: any[] }>("/api/admin/users"),
      apiFetch<{ logs: any[] }>("/api/admin/audit-logs?limit=30"),
    ])
      .then(([u, l]) => {
        setUsers(u.users);
        setLogs(l.logs);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load admin control plane data");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadData();
    } else {
      setLoading(false);
    }
  }, [isAdmin, loadData]);

  if (!isAdmin) {
    return (
      <div className="p-8 rounded-2xl border border-amber-500/30 bg-[#0B0B0B] text-center max-w-lg mx-auto mt-12">
        <Lock className="w-8 h-8 text-amber-400 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-white">Admin Access Only</h2>
        <p className="text-xs text-neutral-300 mt-2">
          User RBAC administration and AI audit logs are restricted to the{" "}
          <strong className="text-amber-300">admin</strong> role.
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-sm flex flex-wrap items-center justify-between gap-4">
        <div>Failed to load Admin Control Plane: {error}</div>
        <button
          onClick={loadData}
          className="px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-100 transition-colors"
        >
          Retry
        </button>
      </div>
    );
  }

  if (loading && users.length === 0) {
    return <div className="text-sm text-neutral-400">Loading Admin Control Plane &amp; AI Governance...</div>;
  }

  const updateRole = async (userId: string, role: string) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role, is_active: true }),
      });
      setStatusMsg(`Updated role to '${role}'.`);
      loadData();
    } catch (err) {
      setStatusMsg(`Failed to update role: ${err instanceof Error ? err.message : "Error"}`);
    }
  };

  const triggerAction = async (endpoint: string, label: string) => {
    setBusy(true);
    setStatusMsg(`Running ${label}...`);
    try {
      await apiFetch(endpoint, { method: "POST" });
      setStatusMsg(`${label} completed successfully.`);
    } catch (err) {
      setStatusMsg(`${label} failed: ${err instanceof Error ? err.message : "Error"}`);
    } finally {
      setBusy(false);
    }
  };

  const roleBadgeClass = (role: string) => {
    if (role === "admin") {
      return "bg-amber-500/15 border border-amber-500/35 text-amber-300";
    }
    if (role === "ops_manager") {
      return "bg-[#F47716]/15 border border-[#F47716]/35 text-[#FFB15C]";
    }
    return "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300";
  };

  const statusBannerClass = statusMsg
    ? statusMsg.toLowerCase().includes("failed")
      ? "bg-rose-500/15 border-rose-500/35 text-rose-200"
      : statusMsg.toLowerCase().includes("running")
        ? "bg-[#F47716]/15 border-[#F47716]/35 text-[#FFB15C]"
        : "bg-emerald-500/15 border-emerald-500/30 text-emerald-200"
    : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#F47716]" /> Admin Control Plane &amp; AI Governance
          </h1>
          <p className="text-sm text-neutral-400">
            Manage RBAC roles, refresh the PostgreSQL analytics star schema, re-score ML models, and audit LangGraph executions
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            disabled={busy}
            onClick={() => triggerAction("/api/admin/refresh-analytics", "Star Schema Refresh")}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#F47716] hover:bg-[#FF8A24] disabled:opacity-50 text-xs font-semibold text-[#050505] shadow-[0_0_20px_-6px_rgba(244,119,22,0.55)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A24]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} /> Refresh Star Schema
          </button>
          <button
            disabled={busy}
            onClick={() => triggerAction("/api/ml/rescore", "ML Re-Scoring Pipeline")}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#141414] hover:bg-[#1C1611] border border-[#F47716]/45 hover:border-[#FF8A24] disabled:opacity-50 text-xs font-semibold text-[#FFB15C] hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} /> Re-Score ML Models
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className={`p-3 rounded-lg border text-xs ${statusBannerClass}`}>
          {statusMsg}
        </div>
      )}

      {/* Users Table */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <h2 className="text-sm font-semibold text-white mb-3">Registered Users &amp; RBAC Roles</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-neutral-400 border-b border-[#242424]">
              <tr>
                <th className="py-2 pr-4">Name</th>
                <th className="py-2 pr-4">Email</th>
                <th className="py-2 pr-4">Hub</th>
                <th className="py-2">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]/70">
              {users.map((u) => (
                <tr key={u.user_id} className="hover:bg-[#141414]/60 transition-colors">
                  <td className="py-2.5 pr-4 text-white font-medium">{u.full_name}</td>
                  <td className="py-2.5 pr-4 font-mono text-neutral-300">{u.email}</td>
                  <td className="py-2.5 pr-4 text-neutral-400">{u.assigned_hub || "All India"}</td>
                  <td className="py-2.5">
                    <div className="inline-flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${roleBadgeClass(u.role)}`}
                      >
                        {u.role}
                      </span>
                      <select
                        value={u.role}
                        onChange={(e) => updateRole(u.user_id, e.target.value)}
                        aria-label={`Change role for ${u.email}`}
                        className="bg-[#141414] border border-[#242424] hover:border-[#F47716]/50 focus:outline-none focus:border-[#F47716] focus:ring-1 focus:ring-[#F47716]/40 rounded-md px-2 py-1 text-xs text-neutral-100 transition-colors"
                      >
                        <option value="admin">admin</option>
                        <option value="ops_manager">ops_manager</option>
                        <option value="analyst">analyst</option>
                      </select>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* AI Audit Logs */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <h2 className="text-sm font-semibold text-white mb-3">Multi-Agent AI &amp; SQL Sandbox Audit Logs</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-neutral-400 border-b border-[#242424]">
              <tr>
                <th className="py-2 pr-3">User</th>
                <th className="py-2 pr-3">Prompt</th>
                <th className="py-2 pr-3">Agents Invoked</th>
                <th className="py-2 pr-3">Provider</th>
                <th className="py-2 pr-3">Latency</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]/70">
              {logs.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-neutral-500">
                    No AI investigations logged yet. Try running a query in the AI Copilot!
                  </td>
                </tr>
              )}
              {logs.map((l) => (
                <tr key={l.audit_id} className="hover:bg-[#141414]/60 transition-colors">
                  <td className="py-2.5 pr-3 font-mono text-neutral-300">{l.user_email || "system"}</td>
                  <td className="py-2.5 pr-3 text-white max-w-xs truncate">{l.prompt}</td>
                  <td className="py-2.5 pr-3">
                    {Array.isArray(l.agents_invoked) && l.agents_invoked.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {l.agents_invoked.map((agent: string, idx: number) => (
                          <span
                            key={`${l.audit_id}-${agent}-${idx}`}
                            className="px-1.5 py-0.5 rounded bg-[#F47716]/15 border border-[#F47716]/30 text-[#FFB15C] font-mono text-[10px]"
                          >
                            {agent}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-neutral-500 font-mono">—</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-neutral-400">{l.llm_provider}</td>
                  <td className="py-2.5 pr-3 text-neutral-300 metric-value">{l.latency_ms} ms</td>
                  <td className="py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        l.status === "success"
                          ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300"
                          : "bg-rose-500/15 border border-rose-500/30 text-rose-300"
                      }`}
                    >
                      {l.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
