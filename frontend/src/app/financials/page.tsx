"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, formatFixed, formatINR } from "@/lib/api";

export default function FinancialsPage() {
  const { hubFilter, canViewFinancials } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFinancials = useCallback(() => {
    if (!canViewFinancials) {
      setLoading(false);
      return;
    }
    const qs = hubFilter ? `?hub_city=${encodeURIComponent(hubFilter)}` : "";
    setLoading(true);
    setError(null);
    apiFetch<any>(`/api/financials/summary${qs}`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load financials"))
      .finally(() => setLoading(false));
  }, [hubFilter, canViewFinancials]);

  useEffect(() => {
    loadFinancials();
  }, [loadFinancials]);

  if (!canViewFinancials) {
    return (
      <div className="p-8 rounded-2xl border border-[#F47716]/35 bg-[#0B0B0B] text-center max-w-lg mx-auto mt-12">
        <Lock className="w-8 h-8 text-[#FF8A24] mx-auto mb-3" />
        <h2 className="text-lg font-bold text-white">Restricted Module (RBAC Enforced)</h2>
        <p className="text-xs text-[#A3A3A3] mt-2">
          Financial profitability, unit economics, and SLA penalty analytics require the{" "}
          <strong className="text-[#FFB15C]">admin</strong> or <strong className="text-[#FFB15C]">ops_manager</strong>{" "}
          role. Sign in with an authorized account on the login page to view this module.
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-sm flex flex-wrap items-center justify-between gap-4">
        <div>Failed to load financial analytics: {error}</div>
        <button
          onClick={loadFinancials}
          className="px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]/60"
        >
          Retry
        </button>
      </div>
    );
  }
  if (loading && !data) return <div className="text-[#A3A3A3] text-sm">Loading Financial & Operational Analytics...</div>;
  if (!data) return null;

  const latest = data.monthly_financials[data.monthly_financials.length - 1] || {};
  const totalRev = data.hub_pnl.reduce((acc: number, r: any) => acc + Number(r.revenue_inr || 0), 0);
  const totalPen = data.hub_pnl.reduce((acc: number, r: any) => acc + Number(r.penalty_cost_inr || 0), 0);
  const totalFixedOverhead = data.hub_pnl.reduce((acc: number, r: any) => acc + Number(r.fixed_operating_cost_inr || 0), 0);
  const totalNetOpProfit = data.hub_pnl.reduce((acc: number, r: any) => acc + Number(r.net_operating_profit_inr || 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Financial &amp; Unit Economics Analytics (INR ₹)</h1>
        <p className="text-sm text-[#A3A3A3]">
          Full unit economics (direct trip costs, maintenance, fixed overhead &amp; SLA penalties) aligned with SQL P&amp;L without double counting
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
          <div className="text-xs text-[#A3A3A3]">Total Realized Revenue (18M)</div>
          <div className="text-2xl font-bold text-white mt-2">{formatINR(totalRev)}</div>
          <div className="text-xs text-[#A3A3A3] mt-1">
            Net Operating Profit: <span className={totalNetOpProfit < 0 ? "text-rose-400" : "text-emerald-400"}>{formatINR(totalNetOpProfit)}</span>
          </div>
        </div>
        <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
          <div className="text-xs text-[#A3A3A3]">Full Cost / Delivery (Latest)</div>
          <div className="text-2xl font-bold text-[#FF8A24] mt-2">₹{formatFixed(latest.cost_per_delivery_inr, 2)}</div>
          <div className="text-xs text-[#A3A3A3] mt-1">
            Direct variable only: ₹{formatFixed(latest.variable_cost_per_delivery_inr, 2)}
          </div>
        </div>
        <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
          <div className="text-xs text-[#A3A3A3]">Full Cost / Successful Delivery</div>
          <div className="text-2xl font-bold text-[#FFB15C] mt-2">₹{formatFixed(latest.cost_per_successful_delivery_inr, 2)}</div>
          <div className="text-xs text-[#A3A3A3] mt-1">
            Fixed Overhead (18M): {formatINR(totalFixedOverhead)}
          </div>
        </div>
        <div className="p-5 rounded-xl border border-rose-500/30 bg-rose-500/10">
          <div className="text-xs text-rose-200">Total SLA & Failure Penalties</div>
          <div className="text-2xl font-bold text-white mt-2">{formatINR(totalPen)}</div>
        </div>
      </div>

      {/* Revenue vs Gross Margin Chart */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <h2 className="text-sm font-semibold text-white mb-4">Monthly Revenue vs. Gross Margin & Net Operating Profit (INR)</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.monthly_financials}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1F1F1F" />
              <XAxis
                dataKey="year_month"
                stroke="#A3A3A3"
                tick={{ fill: "#A3A3A3", fontSize: 11 }}
                axisLine={{ stroke: "#242424" }}
                tickLine={{ stroke: "#242424" }}
              />
              <YAxis
                stroke="#A3A3A3"
                tick={{ fill: "#A3A3A3", fontSize: 11 }}
                axisLine={{ stroke: "#242424" }}
                tickLine={{ stroke: "#242424" }}
              />
              <Tooltip
                contentStyle={{ backgroundColor: "#0B0B0B", border: "1px solid #242424", borderRadius: 8, color: "#FFFFFF" }}
                labelStyle={{ color: "#FFB15C", fontWeight: 600 }}
                itemStyle={{ color: "#E5E5E5" }}
              />
              <Area type="monotone" dataKey="revenue_inr" name="Revenue ₹" stroke="#F47716" fill="#F47716" fillOpacity={0.22} />
              <Area type="monotone" dataKey="gross_margin_inr" name="Gross Margin ₹" stroke="#10B981" fill="#10B981" fillOpacity={0.24} />
              <Area type="monotone" dataKey="net_operating_profit_inr" name="Net Operating Profit ₹" stroke="#FFB15C" fill="#FFB15C" fillOpacity={0.14} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Hub P&L Table */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <h2 className="text-sm font-semibold text-white mb-1">Regional Hub P&L & Unit Economics</h2>
        <p className="text-xs text-[#A3A3A3] mb-3">
          {data.cost_methodology?.double_counting_prevention}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[#A3A3A3] border-b border-[#242424]">
              <tr>
                <th className="py-2 pr-4">Hub</th>
                <th className="py-2 pr-4">Revenue</th>
                <th className="py-2 pr-4">Direct Trip Cost</th>
                <th className="py-2 pr-4">Fuel (Memo)</th>
                <th className="py-2 pr-4">Maint Spend</th>
                <th className="py-2 pr-4">Fixed Overhead</th>
                <th className="py-2 pr-4">SLA Penalties</th>
                <th className="py-2 pr-4">Full Cost / Success</th>
                <th className="py-2 pr-4">Contribution Margin</th>
                <th className="py-2">Net Operating Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]/70">
              {data.hub_pnl.map((h: any) => (
                <tr key={h.hub_city} className="hover:bg-[#141414]/70 transition-colors">
                  <td className="py-2.5 pr-4 font-semibold text-white">{h.hub_city}</td>
                  <td className="py-2.5 pr-4 text-neutral-200">{formatINR(h.revenue_inr)}</td>
                  <td className="py-2.5 pr-4 text-neutral-300">{formatINR(h.direct_cost_inr)}</td>
                  <td className="py-2.5 pr-4 text-[#A3A3A3]">{formatINR(h.fuel_spend_inr)}</td>
                  <td className="py-2.5 pr-4 text-neutral-300">{formatINR(h.maintenance_spend_inr)}</td>
                  <td className="py-2.5 pr-4 text-neutral-300">{formatINR(h.fixed_operating_cost_inr)}</td>
                  <td className="py-2.5 pr-4 text-rose-400">{formatINR(h.penalty_cost_inr)}</td>
                  <td className="py-2.5 pr-4 text-[#FFB15C]">₹{formatFixed(h.cost_per_successful_delivery_inr, 2)}</td>
                  <td className="py-2.5 pr-4 font-semibold text-[#FF8A24]">{formatFixed(h.contribution_margin_pct, 2)}%</td>
                  <td className={`py-2.5 font-bold ${Number(h.net_operating_margin_pct) < 0 ? "text-rose-400" : "text-emerald-400"}`}>
                    {formatFixed(h.net_operating_margin_pct, 2)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cost of Failures & Delays */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <h2 className="text-sm font-semibold text-white mb-3">Financial Cost of Failed & Delayed Deliveries by Root Cause</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[#A3A3A3] border-b border-[#242424]">
              <tr>
                <th className="py-2 pr-4">Outcome Category</th>
                <th className="py-2 pr-4">Deliveries</th>
                <th className="py-2 pr-4">Avg Delay</th>
                <th className="py-2 pr-4">Direct Cost</th>
                <th className="py-2 pr-4">SLA Penalties</th>
                <th className="py-2">Net Contribution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]/70">
              {data.failure_impact.map((f: any) => (
                <tr key={f.outcome_category} className="hover:bg-[#141414]/70 transition-colors">
                  <td className="py-2.5 pr-4 font-medium text-neutral-100">{f.outcome_category}</td>
                  <td className="py-2.5 pr-4 text-neutral-300">{Number(f.deliveries).toLocaleString("en-IN")}</td>
                  <td className="py-2.5 pr-4 text-neutral-300">{f.avg_delay_mins}m</td>
                  <td className="py-2.5 pr-4 text-neutral-300">{formatINR(f.direct_cost_inr)}</td>
                  <td className="py-2.5 pr-4 text-rose-400 font-semibold">{formatINR(f.penalty_cost_inr)}</td>
                  <td className={`py-2.5 font-semibold ${Number(f.gross_margin_inr) < 0 ? "text-rose-400" : "text-emerald-400"}`}>
                    {formatINR(f.gross_margin_inr)}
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
