import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Plus,
  FileCheck,
  Building2,
  MapPin,
  Clock,
  FileText,
  Download,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  FileCheck2,
  FileSpreadsheet,
  FolderArchive,
  Eye,
  TrendingUp,
  BarChart3,
  PieChart as PieChartIcon,
  Activity,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CustomerLocation,
  GeneratedReportRecord,
  NavSection,
  ProcessingHistoryItem,
} from '../types/attendance';
import {
  buildSixMonthAttendanceTrend,
  MonthlyAttendanceTrendPoint,
} from '../utils/attendanceTrend';
import {
  AnalyticsTimeframe,
  buildCustomerDistribution,
  buildMonthlyProcessingActivity,
  buildProcessingPerformance,
  filterHistoryByPeriod,
  filterReportsByPeriod,
} from '../utils/dashboardAnalytics';
import { ResolvedTheme } from '../utils/theme';

interface DashboardViewProps {
  customers: CustomerLocation[];
  reports: GeneratedReportRecord[];
  history: ProcessingHistoryItem[];
  templatesCount: number;
  selectedMonthName: string;
  selectedYear: number;
  resolvedTheme?: ResolvedTheme;
  onNavigate: (section: NavSection) => void;
  onDownloadReport: (report: GeneratedReportRecord) => void;
  onPreviewReport?: (report: GeneratedReportRecord) => void;
}

function useAnimatedNumber(target: number, durationMs = 450): number {
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startValue = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startValue + (target - startValue) * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return display;
}

interface TrendTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: MonthlyAttendanceTrendPoint;
  }>;
}

const AttendanceTrendTooltip: React.FC<TrendTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl px-3.5 py-2.5 shadow-lg text-xs space-y-1.5">
      <p className="font-bold text-[#071426] dark:text-[#F1F5FB] border-b border-[#DCE3EC]/60 dark:border-[#1E3A63] pb-1">
        {point.fullLabel}
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#5A6B82] dark:text-[#94A7C2]">
          <span className="w-2 h-2 rounded-full bg-[#3478F6]" />
          <span>Total Attendance</span>
        </span>
        <span className="font-mono font-bold text-[#164B91] dark:text-[#60A5FA] tabular-nums">
          {point.totalAttendance} day(s)
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#5A6B82] dark:text-[#94A7C2]">
          <span className="w-2 h-2 rounded-full bg-[#EF4444]" />
          <span>Missing Records</span>
        </span>
        <span className="font-mono font-bold text-[#EF4444] tabular-nums">
          {point.missingRecords}
        </span>
      </div>
      <p className="text-[11px] text-[#5A6B82] dark:text-[#94A7C2] pt-0.5 font-mono tabular-nums">
        {point.reportCount} report(s) recorded
      </p>
    </div>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  customers,
  reports,
  history,
  templatesCount,
  selectedMonthName,
  selectedYear,
  resolvedTheme = 'light',
  onNavigate,
  onDownloadReport,
  onPreviewReport,
}) => {
  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>('6m');
  const isDark = resolvedTheme === 'dark';

  const uniqueCustomerNames = useMemo(
    () => new Set(customers.map((c) => c.customerName.trim().toLowerCase())),
    [customers]
  );
  const activeLocationsCount = useMemo(
    () => customers.filter((c) => c.status === 'Active').length,
    [customers]
  );
  const pendingReportsCount = useMemo(
    () => reports.filter((r) => r.validationStatus !== 'Passed').length,
    [reports]
  );
  const reportsThisMonth = useMemo(
    () =>
      reports.filter(
        (r) =>
          r.month.toLowerCase() === selectedMonthName.toLowerCase() && r.year === selectedYear
      ).length,
    [reports, selectedMonthName, selectedYear]
  );

  const animatedReports = useAnimatedNumber(reports.length);
  const animatedCustomers = useAnimatedNumber(uniqueCustomerNames.size);
  const animatedLocations = useAnimatedNumber(activeLocationsCount || customers.length);
  const animatedPending = useAnimatedNumber(pendingReportsCount);

  const filteredReports = useMemo(
    () => filterReportsByPeriod(reports, timeframe, selectedMonthName, selectedYear),
    [reports, timeframe, selectedMonthName, selectedYear]
  );

  const filteredHistory = useMemo(
    () => filterHistoryByPeriod(history, timeframe, selectedMonthName, selectedYear),
    [history, timeframe, selectedMonthName, selectedYear]
  );

  const sixMonthTrend = useMemo(
    () => buildSixMonthAttendanceTrend(filteredReports, selectedMonthName, selectedYear),
    [filteredReports, selectedMonthName, selectedYear]
  );

  const sixMonthAttendanceTotal = useMemo(
    () => sixMonthTrend.reduce((acc, item) => acc + item.totalAttendance, 0),
    [sixMonthTrend]
  );

  const sixMonthMissingTotal = useMemo(
    () => sixMonthTrend.reduce((acc, item) => acc + item.missingRecords, 0),
    [sixMonthTrend]
  );

  const customerDistribution = useMemo(
    () => buildCustomerDistribution(filteredReports, 6),
    [filteredReports]
  );

  const processingPerformance = useMemo(
    () => buildProcessingPerformance(filteredHistory, filteredReports),
    [filteredHistory, filteredReports]
  );

  const monthlyActivity = useMemo(() => {
    const months = timeframe === '3m' ? 3 : timeframe === '12m' ? 12 : 6;
    return buildMonthlyProcessingActivity(
      filteredHistory,
      selectedMonthName,
      selectedYear,
      months
    );
  }, [filteredHistory, selectedMonthName, selectedYear, timeframe]);

  const tickColor = isDark ? '#94A7C2' : '#5A6B82';
  const gridColor = isDark ? '#1E3A63' : '#E2E8F0';
  const axisLineColor = isDark ? '#1E3A63' : '#DCE3EC';

  const quickActions: Array<{
    id: NavSection;
    title: string;
    description: string;
    cta: string;
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
  }> = [
    {
      id: 'prepare',
      title: 'Prepare Attendance',
      description: 'Upload handwritten job cards and generate original-format PDFs.',
      cta: 'Open Workflow',
      icon: FileCheck2,
      accentClass: 'bg-[#00B887]/12 text-[#00B887]',
    },
    {
      id: 'directory',
      title: 'Customer Directory',
      description: 'Manage registered customer entities, codes, and addresses.',
      cta: 'Open Directory',
      icon: Building2,
      accentClass: 'bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#60A5FA]',
    },
    {
      id: 'templates',
      title: 'Primary Templates',
      description: 'Configure master PDF layouts and column detection rules.',
      cta: 'Manage Templates',
      icon: FileSpreadsheet,
      accentClass: 'bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#60A5FA]',
    },
    {
      id: 'reports',
      title: 'Generated Reports',
      description: 'Preview with zoom controls, export ZIP packs, or re-download.',
      cta: 'View Reports',
      icon: FolderArchive,
      accentClass: 'bg-[#00B887]/12 text-[#00B887]',
    },
  ];

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Executive Hero Panel */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#071426] via-[#102E5C] to-[#164B91] text-white p-6 sm:p-8 lg:p-9 shadow-lg border border-[#1E3A63]"
      >
        {/* Subtle Precision Geometric Grid Background */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none opacity-[0.14]"
          aria-hidden="true"
          viewBox="0 0 900 320"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <pattern id="heroGridPattern" width="44" height="44" patternUnits="userSpaceOnUse">
              <path
                d="M 44 0 L 0 0 0 44"
                fill="none"
                stroke="#93C5FD"
                strokeWidth="0.7"
              />
            </pattern>
          </defs>
          <rect width="900" height="320" fill="url(#heroGridPattern)" />
          <motion.circle
            cx="760"
            cy="95"
            r="130"
            fill="none"
            stroke="#3478F6"
            strokeWidth="1.2"
            animate={{ scale: [1, 1.04, 1], opacity: [0.55, 0.8, 0.55] }}
            transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
          />
          <circle
            cx="760"
            cy="95"
            r="84"
            fill="none"
            stroke="#00B887"
            strokeWidth="1"
            strokeDasharray="6 6"
          />
          <line x1="560" y1="320" x2="900" y2="30" stroke="#3478F6" strokeWidth="1" />
        </svg>

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#00B887]">
              SHARP PEST CONTROL SERVICES · COMMAND CENTRE
            </p>
            <h2 className="text-2xl sm:text-3xl lg:text-[34px] font-bold tracking-tight text-white leading-[1.12]">
              ATTENDANCE. SIMPLIFIED.
            </h2>
            <p className="text-sm sm:text-[15px] text-[#DCE3EC]/90 leading-relaxed max-w-xl">
              Transform handwritten job cards into accurate, professionally formatted attendance reports with intelligent automation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('prepare')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#00B887] hover:bg-[#009E74] text-[#071426] text-xs sm:text-sm font-bold rounded-xl active:scale-[0.99] transition-all duration-150 shadow-md whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>CREATE ATTENDANCE REPORT</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-white/10 hover:bg-white/18 text-white border border-white/25 text-xs sm:text-sm font-semibold rounded-xl transition-all duration-150 whitespace-nowrap"
            >
              <span>VIEW REPORTS</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </motion.section>

      {/* Four Real-Data KPI Cards with Count-Up Animation */}
      <section
        aria-label="Attendance Operations Metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 shadow-[0_1px_2px_rgba(7,20,38,0.04)] hover:border-[#3478F6]/60 dark:hover:border-[#3478F6]/70 hover:-translate-y-0.5 transition-all duration-150"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#5A6B82] dark:text-[#94A7C2] min-h-[2rem] leading-tight">
                Total Reports Generated
              </p>
              <p className="text-3xl font-bold text-[#071426] dark:text-white mt-2 tabular-nums font-mono">
                {animatedReports}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center shrink-0">
              <FileCheck className="w-5 h-5" />
            </div>
          </div>
          <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-3 tabular-nums">
            {reportsThisMonth} generated in {selectedMonthName} {selectedYear}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('directory')}
          className="text-left bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 shadow-[0_1px_2px_rgba(7,20,38,0.04)] hover:border-[#3478F6]/60 dark:hover:border-[#3478F6]/70 hover:-translate-y-0.5 transition-all duration-150"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#5A6B82] dark:text-[#94A7C2] min-h-[2rem] leading-tight">
                Registered Customers
              </p>
              <p className="text-3xl font-bold text-[#071426] dark:text-white mt-2 tabular-nums font-mono">
                {animatedCustomers}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#00B887]/12 text-[#00B887] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
          </div>
          <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-3">
            Verified accounts in master directory
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('locations')}
          className="text-left bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 shadow-[0_1px_2px_rgba(7,20,38,0.04)] hover:border-[#3478F6]/60 dark:hover:border-[#3478F6]/70 hover:-translate-y-0.5 transition-all duration-150"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#5A6B82] dark:text-[#94A7C2] min-h-[2rem] leading-tight">
                Active Locations
              </p>
              <p className="text-3xl font-bold text-[#071426] dark:text-white mt-2 tabular-nums font-mono">
                {animatedLocations}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
          </div>
          <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-3 tabular-nums">
            {customers.length} total site address records
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 shadow-[0_1px_2px_rgba(7,20,38,0.04)] hover:border-[#3478F6]/60 dark:hover:border-[#3478F6]/70 hover:-translate-y-0.5 transition-all duration-150"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#5A6B82] dark:text-[#94A7C2] min-h-[2rem] leading-tight">
                Pending Approvals
              </p>
              <p
                className={`text-3xl font-bold mt-2 tabular-nums font-mono ${
                  pendingReportsCount > 0 ? 'text-[#F59E0B]' : 'text-[#00B887]'
                }`}
              >
                {animatedPending}
              </p>
            </div>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                pendingReportsCount > 0
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-[#F59E0B]'
                  : 'bg-[#00B887]/12 text-[#00B887]'
              }`}
            >
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-3 tabular-nums">
            {templatesCount} master template(s) configured
          </p>
        </button>
      </section>

      {/* Executive Analytics Section (4 Interactive Recharts Visualizations + Timeframe Selector) */}
      <section aria-label="Attendance Intelligence Analytics" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#071426] dark:text-white">
              Operations &amp; Attendance Intelligence
            </h3>
            <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
              Live visual metrics calculated directly from saved reports and audit logs
            </p>
          </div>
          <div
            role="group"
            aria-label="Analytics timeframe filter"
            className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] self-start"
          >
            {(
              [
                { id: '3m', label: '3M' },
                { id: '6m', label: '6M' },
                { id: '12m', label: '12M' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTimeframe(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  timeframe === opt.id
                    ? 'bg-[#164B91] text-white shadow-xs'
                    : 'text-[#5A6B82] dark:text-[#94A7C2] hover:text-[#071426] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* Chart 1: Attendance vs Missing Records */}
          <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center shrink-0">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[#071426] dark:text-white">
                    Attendance vs. Missing Records
                  </h4>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5 tabular-nums">
                    {sixMonthTrend[0]?.shortLabel} –{' '}
                    {sixMonthTrend[sixMonthTrend.length - 1]?.shortLabel} ·{' '}
                    {sixMonthAttendanceTotal} present day(s) · {sixMonthMissingTotal} missing
                  </p>
                </div>
              </div>
            </div>

            <div className="h-[245px] w-full min-w-0" data-testid="attendance-trend-chart">
              <ResponsiveContainer width="100%" height={245}>
                <AreaChart
                  data={sixMonthTrend}
                  margin={{ top: 8, right: 12, left: -14, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="totalAttendanceFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3478F6" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#3478F6" stopOpacity={0.01} />
                    </linearGradient>
                    <linearGradient id="missingRecordsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#EF4444" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#EF4444" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={{ stroke: axisLineColor }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<AttendanceTrendTooltip />} />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    height={30}
                    iconType="circle"
                    wrapperStyle={{ fontSize: '11px', color: tickColor }}
                  />
                  <Area
                    type="monotone"
                    dataKey="totalAttendance"
                    name="Total Attendance"
                    stroke="#3478F6"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#totalAttendanceFill)"
                    dot={{ r: 3.5, fill: isDark ? '#0D1F38' : '#FFFFFF', stroke: '#3478F6', strokeWidth: 2 }}
                    activeDot={{ r: 5.5, fill: '#3478F6', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="missingRecords"
                    name="Missing Records"
                    stroke="#EF4444"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#missingRecordsFill)"
                    dot={{ r: 3.5, fill: isDark ? '#0D1F38' : '#FFFFFF', stroke: '#EF4444', strokeWidth: 2 }}
                    activeDot={{ r: 5.5, fill: '#EF4444', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Customer-wise Report Distribution */}
          <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-9 h-9 rounded-xl bg-[#00B887]/12 text-[#00B887] flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#071426] dark:text-white">
                  Customer-wise Attendance Distribution
                </h4>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                  Verified attendance days &amp; reports grouped by customer entity
                </p>
              </div>
            </div>

            {customerDistribution.length === 0 ? (
              <div className="h-[245px] flex items-center justify-center text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                No customer report data in selected timeframe.
              </div>
            ) : (
              <div className="h-[245px] w-full min-w-0">
                <ResponsiveContainer width="100%" height={245}>
                  <BarChart
                    data={customerDistribution}
                    margin={{ top: 8, right: 12, left: -14, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                    <XAxis
                      dataKey="shortName"
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={{ stroke: axisLineColor }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#0D1F38' : '#FFFFFF',
                        borderColor: isDark ? '#1E3A63' : '#DCE3EC',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: isDark ? '#F1F5FB' : '#071426',
                      }}
                    />
                    <Legend
                      verticalAlign="top"
                      align="right"
                      height={30}
                      iconType="circle"
                      wrapperStyle={{ fontSize: '11px', color: tickColor }}
                    />
                    <Bar
                      dataKey="attendanceDays"
                      name="Present Days"
                      fill="#164B91"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={36}
                    />
                    <Bar
                      dataKey="reportsCount"
                      name="Reports"
                      fill="#00B887"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Chart 3: Job Card Processing Performance */}
          <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#EBF1FA] dark:bg-[#163159] text-[#164B91] dark:text-[#3478F6] flex items-center justify-center shrink-0">
                  <PieChartIcon className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[#071426] dark:text-white">
                    Job Card Processing Performance
                  </h4>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5 tabular-nums">
                    {processingPerformance.totalOperations} operation(s) ·{' '}
                    {processingPerformance.successRatePercent}% clean completion rate
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
              <div className="h-[220px] w-full min-w-0">
                {processingPerformance.statusSlices.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                    No processing runs yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Pie
                        data={processingPerformance.statusSlices}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={82}
                        paddingAngle={3}
                      >
                        {processingPerformance.statusSlices.map((slice) => (
                          <Cell key={slice.name} fill={slice.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isDark ? '#0D1F38' : '#FFFFFF',
                          borderColor: isDark ? '#1E3A63' : '#DCE3EC',
                          borderRadius: '12px',
                          fontSize: '12px',
                          color: isDark ? '#F1F5FB' : '#071426',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-between">
                  <span className="font-semibold text-[#00B887]">Completed Runs</span>
                  <span className="font-mono font-bold tabular-nums text-[#071426] dark:text-white">
                    {processingPerformance.completedCount}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-between">
                  <span className="font-semibold text-[#F59E0B]">Warnings Flagged</span>
                  <span className="font-mono font-bold tabular-nums text-[#071426] dark:text-white">
                    {processingPerformance.warningCount}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-between">
                  <span className="font-semibold text-[#EF4444]">Failed Runs</span>
                  <span className="font-mono font-bold tabular-nums text-[#071426] dark:text-white">
                    {processingPerformance.failedCount}
                  </span>
                </div>
                <p className="text-[11px] text-[#5A6B82] dark:text-[#94A7C2] tabular-nums pt-0.5">
                  Reports passed: {processingPerformance.passedReportsCount} · Needs review:{' '}
                  {processingPerformance.reviewReportsCount}
                </p>
              </div>
            </div>
          </div>

          {/* Chart 4: Monthly Processing Activity */}
          <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-9 h-9 rounded-xl bg-[#00B887]/12 text-[#00B887] flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#071426] dark:text-white">
                  Monthly Processing Activity
                </h4>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                  Job card documents scanned and service dates extracted per month
                </p>
              </div>
            </div>

            <div className="h-[220px] w-full min-w-0">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  data={monthlyActivity}
                  margin={{ top: 8, right: 12, left: -14, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={{ stroke: axisLineColor }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#0D1F38' : '#FFFFFF',
                      borderColor: isDark ? '#1E3A63' : '#DCE3EC',
                      borderRadius: '12px',
                      fontSize: '12px',
                      color: isDark ? '#F1F5FB' : '#071426',
                    }}
                  />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    height={30}
                    iconType="circle"
                    wrapperStyle={{ fontSize: '11px', color: tickColor }}
                  />
                  <Bar
                    dataKey="datesExtracted"
                    name="Dates Extracted"
                    fill="#3478F6"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="documentsProcessed"
                    name="Documents Scanned"
                    fill="#00B887"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Actions */}
      <section aria-label="Quick Actions" className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-[0.1em] text-[#5A6B82] dark:text-[#94A7C2]">
          Quick Actions
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {quickActions.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.id}
                className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 shadow-[0_1px_2px_rgba(7,20,38,0.04)] hover:border-[#3478F6]/50 hover:-translate-y-0.5 transition-all duration-150 flex flex-col justify-between gap-4"
              >
                <div>
                  <div
                    className={`w-10 h-10 rounded-xl ${card.accentClass} flex items-center justify-center mb-3.5`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-bold text-[#071426] dark:text-white">
                    {card.title}
                  </h4>
                  <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1.5 leading-relaxed">
                    {card.description}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(card.id)}
                  className="inline-flex items-center justify-between w-full px-3.5 py-2 text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-xl hover:bg-[#EBF1FA] dark:hover:bg-[#163159] transition-colors"
                >
                  <span>{card.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Reports & Latest Processing Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(7,20,38,0.04)]">
          <div className="px-6 py-4 border-b border-[#DCE3EC] dark:border-[#1E3A63] flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-[#071426] dark:text-white">
                Recent Attendance Reports
              </h3>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                Latest original-format PDF attendance reports generated
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>View all reports</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {reports.length === 0 ? (
            <div className="p-8 text-center">
              <FileText className="w-8 h-8 text-[#5A6B82] dark:text-[#94A7C2] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#071426] dark:text-white">
                No attendance reports generated yet
              </p>
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-1 mb-4">
                Upload an original attendance PDF and handwritten job cards to generate your first report.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('prepare')}
                className="px-4 py-2 bg-[#00B887] text-[#071426] text-xs font-bold rounded-xl hover:bg-[#009E74]"
              >
                Prepare Attendance Report
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F5F7FC] dark:bg-[#071426] text-xs font-semibold text-[#5A6B82] dark:text-[#94A7C2] border-b border-[#DCE3EC] dark:border-[#1E3A63]">
                    <th className="py-3 px-4">Customer &amp; Location</th>
                    <th className="py-3 px-4">Period</th>
                    <th className="py-3 px-4 text-right">Present Days</th>
                    <th className="py-3 px-4">Validation</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63] text-sm">
                  {reports.slice(0, 5).map((report) => (
                    <tr
                      key={report.id}
                      className="hover:bg-[#F5F7FC]/80 dark:hover:bg-[#102644] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#071426] dark:text-white">
                          {report.customerName}
                        </div>
                        <div className="text-xs text-[#5A6B82] dark:text-[#94A7C2]">
                          {report.locationName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[#071426] dark:text-[#DCE3EC] whitespace-nowrap">
                        {report.month} {report.year}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#071426] dark:text-white">
                        {report.presentDatesCount}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            report.validationStatus === 'Passed'
                              ? 'text-[#00B887]'
                              : 'text-[#F59E0B]'
                          }`}
                        >
                          {report.validationStatus === 'Passed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          <span>{report.validationStatus}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {onPreviewReport && (
                            <button
                              type="button"
                              onClick={() => onPreviewReport(report)}
                              aria-label={`Preview ${report.filename}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#071426] dark:text-[#DCE3EC] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-lg hover:bg-[#F5F7FC] dark:hover:bg-[#163159] transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#164B91] dark:text-[#60A5FA]" />
                              <span className="hidden sm:inline">Preview</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDownloadReport(report)}
                            aria-label={`Download ${report.filename}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#164B91] rounded-lg hover:bg-[#0E356B] transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Latest Processing Activity */}
        <div className="bg-white dark:bg-[#0D1F38] border border-[#DCE3EC] dark:border-[#1E3A63] rounded-2xl p-5 shadow-[0_1px_2px_rgba(7,20,38,0.04)] flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-base font-bold text-[#071426] dark:text-white">
                  Processing Activity
                </h3>
                <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5">
                  Recent audit trail events
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-semibold text-[#164B91] dark:text-[#60A5FA] hover:underline"
              >
                View all
              </button>
            </div>

            {history.length === 0 ? (
              <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] py-4">
                No processing events recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[#DCE3EC]/60 dark:divide-[#1E3A63]">
                {history.slice(0, 4).map((h) => (
                  <div key={h.id} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#071426] dark:text-white truncate">
                        {h.action}
                      </p>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          h.status === 'Completed'
                            ? 'text-[#00B887]'
                            : h.status === 'Warning'
                              ? 'text-[#F59E0B]'
                              : 'text-[#EF4444]'
                        }`}
                      >
                        {h.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#5A6B82] dark:text-[#94A7C2] mt-0.5 truncate">
                      {h.customerName} · {h.locationName}
                    </p>
                    <p className="text-[11px] text-[#5A6B82]/80 dark:text-[#7F97B8] mt-0.5 font-mono tabular-nums">
                      {h.monthLabel} · {h.datesExtracted} date(s)
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('locations')}
            className="w-full flex items-center justify-between p-3 rounded-xl bg-[#F5F7FC] dark:bg-[#071426] border border-[#DCE3EC] dark:border-[#1E3A63] hover:bg-[#EBF1FA] dark:hover:bg-[#163159] transition-colors text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <MapPin className="w-4 h-4 text-[#164B91] dark:text-[#3478F6] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#071426] dark:text-white truncate">
                  Location Management
                </p>
                <p className="text-[11px] text-[#5A6B82] dark:text-[#94A7C2] truncate">
                  {customers.length} verified site addresses
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#5A6B82] dark:text-[#94A7C2] shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
};
