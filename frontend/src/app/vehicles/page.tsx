"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertOctagon, Cpu, Flame, Wrench } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, formatFixed, formatINR, toFiniteNumber } from "@/lib/api";

export default function VehiclesAndMLPage() {
  const { hubFilter } = useAuth();
  const [health, setHealth] = useState<any>(null);
  const [runs, setRuns] = useState<any[]>([]);
  const [riskList, setRiskList] = useState<any[]>([]);
  const [anomalies, setAnomalies] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadVehiclesData = useCallback(() => {
    const qs = hubFilter ? `?hub_city=${encodeURIComponent(hubFilter)}` : "";
    setLoading(true);
    setError(null);
    Promise.all([
      apiFetch<any>(`/api/vehicles/health${qs}`),
      apiFetch<{ runs: any[] }>("/api/ml/runs"),
      apiFetch<{ predictions: any[] }>(`/api/ml/maintenance-risk${qs}`),
      apiFetch<{ anomalies: any[] }>(`/api/ml/fuel-anomalies${qs ? `${qs}&limit=25` : "?limit=25"}`),
    ])
      .then(([h, r, mr, fa]) => {
        setHealth(h);
        setRuns(r.runs);
        setRiskList(mr.predictions);
        setAnomalies(fa.anomalies);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Failed to load vehicle health and ML predictions");
      })
      .finally(() => setLoading(false));
  }, [hubFilter]);

  useEffect(() => {
    loadVehiclesData();
  }, [loadVehiclesData]);

  if (error) {
    return (
      <div className="p-5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-sm flex flex-wrap items-center justify-between gap-4">
        <div>Failed to load Vehicle Health &amp; ML data: {error}</div>
        <button
          onClick={loadVehiclesData}
          className="px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F47716]/60"
        >
          Retry
        </button>
      </div>
    );
  }

  if (loading && !health) return <div className="text-sm text-[#A3A3A3]">Loading Vehicle Health & ML Intelligence...</div>;
  if (!health) return null;

  const highRiskCount = riskList.filter((r) => r.risk_tier === "HIGH").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Vehicle Health &amp; Predictive ML Intelligence</h1>
        <p className="text-sm text-[#A3A3A3]">
          Fuel cost/km, repair downtime, Isolation Forest fuel anomaly detection & 30-day preventive maintenance risk scoring
        </p>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
          <div className="flex items-center justify-between text-xs text-[#A3A3A3]">
            <span>Total Fuel Expenditure</span>
            <Flame className="w-4 h-4 text-[#F47716]" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{formatINR(health.fuel_summary?.total_fuel_spend_inr)}</div>
          <div className="text-xs text-[#A3A3A3] mt-1">
            Avg Fuel Cost: ₹{health.fuel_summary?.avg_fuel_cost_per_km_inr}/km
          </div>
        </div>

        <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
          <div className="flex items-center justify-between text-xs text-[#A3A3A3]">
            <span>Unplanned Breakdowns</span>
            <Wrench className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{health.maintenance_summary?.unplanned_breakdowns}</div>
          <div className="text-xs text-[#A3A3A3] mt-1">
            Total Downtime: {health.maintenance_summary?.total_downtime_hrs} hrs · {formatINR(health.maintenance_summary?.total_repair_cost_inr)}
          </div>
        </div>

        <div className="p-5 rounded-xl border border-rose-500/30 bg-rose-500/10">
          <div className="flex items-center justify-between text-xs text-rose-200">
            <span>HIGH Maintenance Risk (30d)</span>
            <AlertOctagon className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{highRiskCount} Vehicles</div>
          <div className="text-xs text-rose-200/80 mt-1">Prioritize workshop inspection within 7 days</div>
        </div>

        <div className="p-5 rounded-xl border border-[#F47716]/35 bg-[#F47716]/10">
          <div className="flex items-center justify-between text-xs text-[#FFB15C]">
            <span>Flagged Fuel Anomalies</span>
            <Cpu className="w-4 h-4 text-[#FF8A24]" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{anomalies.length} Shown</div>
          <div className="text-xs text-[#FFB15C]/80 mt-1">Isolation Forest + peer residual detector</div>
        </div>
      </div>

      {/* ML Evaluation Benchmarks (Baseline vs Model) */}
      {runs.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {runs.map((run) => (
            <div key={run.run_id} className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white font-mono">{run.model_name}</h2>
                <span className="text-[11px] px-2 py-0.5 rounded bg-[#F47716]/15 text-[#FFB15C] border border-[#F47716]/35 font-mono">
                  {run.model_version}
                </span>
              </div>
              <p className="text-xs text-[#A3A3A3] mt-1">{run.algorithm}</p>
              <div className="text-[11px] text-neutral-500 mt-1">
                Train: {run.train_start_date} → {run.train_end_date} · Holdout Test: {run.test_start_date} → {run.test_end_date}
              </div>
              <div className="grid grid-cols-2 gap-3 mt-4 text-xs">
                <div className="p-3 rounded-lg bg-[#141414] border border-[#242424] text-neutral-400">
                  <div className="text-[#A3A3A3] font-semibold mb-1">Baseline Metrics</div>
                  <div>PR-AUC: <span className="text-neutral-200 font-mono">{run.baseline_metrics?.pr_auc}</span></div>
                  <div>ROC-AUC: <span className="text-neutral-200 font-mono">{run.baseline_metrics?.roc_auc}</span></div>
                  <div>F1 Score: <span className="text-neutral-200 font-mono">{run.baseline_metrics?.f1}</span></div>
                </div>
                <div className="p-3 rounded-lg bg-[#F47716]/10 border border-[#F47716]/30 text-neutral-300">
                  <div className="text-[#FFB15C] font-semibold mb-1">ML Model Metrics</div>
                  <div>PR-AUC: <span className="text-white font-bold font-mono">{run.model_metrics?.pr_auc}</span></div>
                  <div>ROC-AUC: <span className="text-white font-bold font-mono">{run.model_metrics?.roc_auc}</span></div>
                  <div>F1 Score: <span className="text-white font-bold font-mono">{run.model_metrics?.f1}</span></div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Monthly Downtime & Repair Trend */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <h2 className="text-sm font-semibold text-white mb-4">Monthly Unplanned Breakdowns & Downtime Hours</h2>
        <div className="h-60">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={health.monthly_maintenance}>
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
                cursor={{ fill: "rgba(244, 119, 22, 0.08)" }}
                contentStyle={{ backgroundColor: "#0B0B0B", border: "1px solid #242424", borderRadius: 8, color: "#FFFFFF" }}
                labelStyle={{ color: "#FFB15C", fontWeight: 600 }}
                itemStyle={{ color: "#E5E5E5" }}
              />
              <Bar dataKey="downtime_hrs" name="Downtime Hours" fill="#f43f5e" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Preventive Maintenance Risk Table */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <h2 className="text-sm font-semibold text-white mb-3">30-Day Preventive Maintenance Risk Watchlist</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[#A3A3A3] border-b border-[#242424]">
              <tr>
                <th className="py-2 pr-3">Vehicle</th>
                <th className="py-2 pr-3">Hub / Type</th>
                <th className="py-2 pr-3">Risk Prob</th>
                <th className="py-2 pr-3">Tier</th>
                <th className="py-2 pr-3">Since Service</th>
                <th className="py-2 pr-3">Fuel Drop (30d)</th>
                <th className="py-2">Recommended Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]/70">
              {riskList.slice(0, 15).map((r) => (
                <tr key={r.risk_id} className="hover:bg-[#141414]/70 transition-colors">
                  <td className="py-2.5 pr-3 font-mono font-semibold text-white">{r.registration_no}</td>
                  <td className="py-2.5 pr-3 text-neutral-300">
                    {r.hub_city} · {r.vehicle_type} ({r.model_year})
                  </td>
                  <td className="py-2.5 pr-3 font-bold text-white">
                    {(() => {
                      const prob = toFiniteNumber(r.risk_probability);
                      return prob !== null ? `${formatFixed(prob * 100, 1)}%` : "—";
                    })()}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        r.risk_tier === "HIGH"
                          ? "bg-rose-500/20 text-rose-300 border-rose-500/30"
                          : r.risk_tier === "MEDIUM"
                            ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
                            : "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                      }`}
                    >
                      {r.risk_tier}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-neutral-300">
                    {r.days_since_service ?? "—"}d /{" "}
                    {toFiniteNumber(r.km_since_service)?.toLocaleString("en-IN") ?? "—"} km
                  </td>
                  <td className="py-2.5 pr-3 text-[#FFB15C]">-{r.recent_fuel_drop_pct}%</td>
                  <td className="py-2.5 text-neutral-300 max-w-xs">{r.recommended_action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fuel Anomalies Explorer */}
      <div className="p-5 rounded-xl border border-[#242424] bg-[#0B0B0B]">
        <h2 className="text-sm font-semibold text-white mb-3">Detected Fuel Consumption Anomalies (Isolation Forest)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[#A3A3A3] border-b border-[#242424]">
              <tr>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Vehicle</th>
                <th className="py-2 pr-3">Observed vs Rated</th>
                <th className="py-2 pr-3">Severity</th>
                <th className="py-2">Diagnostic Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]/70">
              {anomalies.slice(0, 12).map((a) => (
                <tr key={a.anomaly_id} className="hover:bg-[#141414]/70 transition-colors">
                  <td className="py-2.5 pr-3 font-mono text-neutral-300">{a.refuel_date}</td>
                  <td className="py-2.5 pr-3 font-mono text-white">
                    {a.registration_no} <span className="text-[#A3A3A3]">({a.hub_city})</span>
                  </td>
                  <td className="py-2.5 pr-3 text-rose-300 font-semibold">
                    {a.km_per_unit} vs {a.expected_km_per_unit} km/unit
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                        a.severity === "critical"
                          ? "bg-rose-500/20 text-rose-300 border-rose-500/30"
                          : "bg-amber-500/20 text-amber-300 border-amber-500/30"
                      }`}
                    >
                      {a.severity}
                    </span>
                  </td>
                  <td className="py-2.5 text-neutral-300">{a.explanation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
