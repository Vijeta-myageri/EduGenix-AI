import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Presentation, 
  Users, 
  School,
  X,
  Search,
  Building2,
  ChevronRight
} from 'lucide-react';
import { DEPARTMENTS, Department } from '../lib/departments';
import campusBg from '../assets/bec_original_campus.png';

export default function WelcomePage() {
  const navigate = useNavigate();
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [deptSearch, setDeptSearch] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const reducedMotionRef = useRef<boolean>(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mediaQuery.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
      if (e.matches && containerRef.current) {
        containerRef.current.style.setProperty('--parallax-x', '0');
        containerRef.current.style.setProperty('--parallax-y', '0');
      }
    };
    mediaQuery.addEventListener('change', handleMotionChange);
    return () => {
      mediaQuery.removeEventListener('change', handleMotionChange);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const updateParallax = useCallback((clientX: number, clientY: number) => {
    if (reducedMotionRef.current || !containerRef.current) return;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      if (!containerRef.current) return;
      const { innerWidth, innerHeight } = window;
      const normX = Math.max(-1, Math.min(1, (clientX / innerWidth - 0.5) * 2));
      const normY = Math.max(-1, Math.min(1, (clientY / innerHeight - 0.5) * 2));
      containerRef.current.style.setProperty('--parallax-x', normX.toFixed(3));
      containerRef.current.style.setProperty('--parallax-y', normY.toFixed(3));
    });
  }, []);

  const resetParallax = useCallback(() => {
    if (!containerRef.current) return;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      if (!containerRef.current) return;
      containerRef.current.style.setProperty('--parallax-x', '0');
      containerRef.current.style.setProperty('--parallax-y', '0');
    });
  }, []);

  const filteredDepartments = DEPARTMENTS.filter(
    (dept: Department) =>
      dept.name.toLowerCase().includes(deptSearch.toLowerCase()) ||
      dept.code.toLowerCase().includes(deptSearch.toLowerCase()) ||
      dept.shortName.toLowerCase().includes(deptSearch.toLowerCase())
  );

  const handleSelectDeptAndContinue = (branchId: string) => {
    setShowDeptModal(false);
    navigate(`/auth/login?branch=${branchId}`);
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={(e) => updateParallax(e.clientX, e.clientY)}
      onMouseLeave={resetParallax}
      onTouchMove={(e) => {
        if (e.touches && e.touches[0]) {
          updateParallax(e.touches[0].clientX, e.touches[0].clientY);
        }
      }}
      onTouchEnd={resetParallax}
      className="relative min-h-screen lg:h-screen lg:max-h-screen w-full flex flex-col justify-between overflow-x-hidden lg:overflow-hidden selection:bg-[#5B46B5] selection:text-white bg-[#F7F6F2]"
    >
      {/* 1. BACKGROUND PHOTOGRAPH & INTERACTIVE WAVE LAYER (Positive z-index so it is never hidden behind body or App container) */}
      <div 
        className="absolute inset-0 z-0 overflow-hidden pointer-events-none"
        aria-hidden="true"
      >
        <div className="absolute -inset-4 welcome-parallax-bg">
          <img
            src={campusBg}
            onError={(e) => {
              // Fallback to static public path if needed
              (e.currentTarget as HTMLImageElement).src = '/assets/bec_original_campus.png';
            }}
            alt="Basaveshwar Engineering College Campus"
            className="absolute inset-0 h-full w-full object-cover object-center scale-105 filter blur-[3.5px] transition-all duration-700 welcome-campus-drift"
            loading="eager"
          />
        </div>

        {/* Subtle Light Overlay for Foreground Contrast & Readability */}
        <div className="absolute inset-0 bg-white/15 bg-gradient-to-b from-white/25 via-transparent to-[#102A54]/15" />

        {/* Subtle Interactive Flowing Wave Layers across the Campus Background */}
        <div className="absolute inset-0 overflow-hidden welcome-parallax-waves">
          {/* Upper Soft Luminous Wave Ribbon */}
          <svg
            className="absolute top-[12%] left-0 w-[200%] h-40 sm:h-56 opacity-35 welcome-wave-fast"
            viewBox="0 0 1440 320"
            preserveAspectRatio="none"
          >
            <path
              fill="rgba(255, 255, 255, 0.45)"
              d="M0,160 C240,96 480,224 720,160 C960,96 1200,224 1440,160 L1440,0 L0,0 Z"
            />
          </svg>

          {/* Mid-Screen Gentle Flowing Wave */}
          <svg
            className="absolute top-[38%] left-0 w-[200%] h-48 sm:h-64 opacity-30 welcome-wave-slow"
            viewBox="0 0 1440 320"
            preserveAspectRatio="none"
          >
            <path
              fill="rgba(91, 70, 181, 0.12)"
              d="M0,192 C180,120 360,250 540,180 C720,110 900,240 1080,176 C1260,112 1350,210 1440,192 L1440,320 L0,320 Z"
            />
          </svg>

          {/* Lower Flowing Wave Layer 1 */}
          <svg
            className="absolute bottom-0 left-0 w-[200%] h-44 sm:h-60 opacity-45 welcome-wave-slow"
            viewBox="0 0 1440 320"
            preserveAspectRatio="none"
          >
            <path
              fill="rgba(255, 255, 255, 0.42)"
              d="M0,224 C240,140 480,280 720,208 C960,136 1200,272 1440,208 L1440,320 L0,320 Z"
            />
          </svg>

          {/* Lower Flowing Wave Layer 2 (Counter-phase) */}
          <svg
            className="absolute bottom-0 left-0 w-[200%] h-36 sm:h-52 opacity-35 welcome-wave-medium"
            viewBox="0 0 1440 320"
            preserveAspectRatio="none"
          >
            <path
              fill="rgba(16, 42, 84, 0.10)"
              d="M0,192 C300,260 600,120 900,200 C1140,264 1300,150 1440,192 L1440,320 L0,320 Z"
            />
          </svg>
        </div>
      </div>

      {/* 2. FOREGROUND CONTENT WRAPPER (z-10 above background) */}
      <div className="relative z-10 flex-1 flex flex-col justify-between w-full h-full">
      {/* TOP BAR: Clean & Non-intrusive Navigation */}
      <header className="relative z-30 w-full px-4 sm:px-8 lg:px-12 pt-3 sm:pt-4 flex items-center justify-between shrink-0">
        {/* Subtle Institutional Accreditation Badge */}
        <div className="inline-flex items-center gap-2 rounded-full border border-white/75 bg-white/80 backdrop-blur-md px-3.5 py-1 text-[11px] font-bold text-[#102A54] shadow-xs welcome-parallax-decor">
          <span className="flex h-2 w-2 rounded-full bg-[#268F83] animate-pulse" />
          <span>Autonomous Institution Affiliated to VTU · Estd. 1963</span>
        </div>

        {/* Top-Right: Slightly Enlarged Departments Option Button */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setShowDeptModal(true)}
            className="group inline-flex items-center gap-2 rounded-full border border-white/85 bg-white/90 hover:bg-white text-[#102A54] hover:text-[#5B46B5] backdrop-blur-md px-5 sm:px-6 py-2 sm:py-2.5 text-xs sm:text-sm font-bold shadow-sm hover:shadow-md transition-all duration-200 hover:scale-[1.03] active:scale-95 cursor-pointer"
            title="Browse College Academic Departments"
          >
            <School className="h-4 w-4 sm:h-5 sm:w-5 text-[#5B46B5] transition-transform duration-200 group-hover:scale-110" />
            <span>Departments</span>
          </button>
        </div>
      </header>

      {/* MAIN CONTENT AREA: Proportioned to match reference image */}
      <main className="relative z-10 flex-1 flex flex-col justify-between px-4 sm:px-8 lg:px-12 py-2 max-w-[1800px] mx-auto w-full">
        
        {/* 1. TOP HEADER: Authentic College Logo Emblem & Heading */}
        <div className="text-center shrink-0 pt-1 sm:pt-2 welcome-parallax-decor">
          {/* Authentic College Seal Emblem - Noticeably Increased Size */}
          <div className="flex justify-center">
            <img 
              src="/assets/bec_logo.png" 
              alt="Basaveshwar Engineering College Logo" 
              className="h-24 sm:h-32 md:h-36 lg:h-40 xl:h-44 w-auto object-contain transition-transform duration-300 hover:scale-[1.02] filter drop-shadow-md"
            />
          </div>

          {/* College Name Heading - Increased Font Size, Bold & Professional */}
          <h1 className="font-serif-college font-black text-xl sm:text-3xl md:text-4xl lg:text-[42px] leading-tight tracking-[0.05em] text-[#102A54] uppercase mt-2 sm:mt-3">
            BASAVESHWAR ENGINEERING COLLEGE,
            <span className="block mt-0.5 sm:mt-1 tracking-[0.08em]">BAGALKOTE</span>
          </h1>

          {/* Collegiate Diamond Divider Line */}
          <div className="flex items-center justify-center gap-2.5 sm:gap-3.5 mt-2.5 sm:mt-3">
            <div className="h-[1.5px] w-24 sm:w-44 md:w-56 bg-gradient-to-r from-transparent via-[#102A54]/40 to-[#102A54]/80 welcome-divider-motion" />
            <div className="h-2 w-2 rotate-45 bg-[#102A54] welcome-diamond-motion" />
            <div className="h-[1.5px] w-24 sm:w-44 md:w-56 bg-gradient-to-l from-transparent via-[#102A54]/40 to-[#102A54]/80 welcome-divider-motion" />
          </div>
        </div>

        {/* 2. CENTER SECTION: Education/AI Logo, EDUGENIX_AI & Subtitle with Soft Luminous Halo */}
        <div className="my-auto py-3 sm:py-5 lg:py-6 text-center relative flex flex-col items-center justify-center">
          
          {/* Soft luminous white aura behind center elements with gentle floating movement */}
          <div className="relative overflow-hidden inline-flex flex-col items-center px-6 sm:px-14 md:px-20 py-3 sm:py-5 rounded-3xl bg-white/50 backdrop-blur-xs shadow-sm shadow-white/40 welcome-center-float">
            {/* Subtle internal wave shimmer inside glass panel */}
            <svg
              className="pointer-events-none absolute -bottom-2 left-0 w-[200%] h-12 opacity-30 welcome-wave-fast"
              viewBox="0 0 1440 120"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                fill="rgba(255, 255, 255, 0.7)"
                d="M0,64 C360,12 720,108 1080,60 C1260,36 1380,84 1440,64 L1440,120 L0,120 Z"
              />
            </svg>

            {/* Education / AI Graduation Cap & Book Logo - Increased Size */}
            <div className="relative z-10 flex justify-center mb-1.5 sm:mb-2">
              <img 
                src="/assets/edugenix_icon.png" 
                alt="EduGenix AI Emblem" 
                className="h-14 sm:h-18 md:h-22 lg:h-24 w-auto object-contain drop-shadow-sm transition-transform hover:scale-105 duration-300"
              />
            </div>

            {/* Significantly Enlarged Project Name - Main Visual Highlight */}
            <h2 className="relative z-10 font-display font-black text-4xl sm:text-6xl md:text-7xl lg:text-8xl xl:text-[92px] tracking-tight leading-none filter drop-shadow-xs">
              <span className="text-[#102A54]">EDUGENIX</span>
              <span className="text-[#5B46B5]">_AI</span>
            </h2>

            {/* Subtle Diamond Divider Under Project Name */}
            <div className="relative z-10 flex items-center justify-center gap-2 sm:gap-3 mt-2 sm:mt-3">
              <div className="h-[1px] w-16 sm:w-28 bg-gradient-to-r from-transparent via-[#102A54]/30 to-[#102A54]/70 welcome-divider-motion" />
              <div className="h-1.5 w-1.5 rotate-45 bg-[#102A54] welcome-diamond-motion" />
              <div className="h-[1px] w-16 sm:w-28 bg-gradient-to-l from-transparent via-[#102A54]/30 to-[#102A54]/70 welcome-divider-motion" />
            </div>

            {/* Project Subtitle */}
            <p className="relative z-10 font-display text-xs sm:text-base md:text-lg font-semibold text-[#102A54] leading-snug sm:leading-relaxed max-w-2xl mx-auto mt-2 sm:mt-2.5 px-2">
              An Agentic AI-Based Intelligent Academic
              <span className="block font-medium">Learning, Assessment and Analytics Platform</span>
            </p>
          </div>
        </div>

        {/* 3. LOWER SECTION: Translucent Information Cards (Extreme Bottom-Left & Extreme Bottom-Right at exact same level) */}
        <div className="shrink-0 pt-2 pb-3 sm:pb-5 w-full flex flex-col md:flex-row justify-between items-stretch md:items-end gap-4 lg:gap-8 welcome-parallax-decor">
          
          {/* Extreme Bottom-Left Information Card: Guided By */}
          <div className="w-full md:w-auto md:min-w-[340px] lg:min-w-[380px] md:-ml-3 lg:-ml-6 rounded-[24px] sm:rounded-[28px] border border-white/80 bg-white/85 backdrop-blur-md p-3.5 sm:p-4.5 lg:p-5 shadow-lg shadow-black/5 flex items-center gap-3.5 sm:gap-4 transition-all hover:bg-white/95 hover:shadow-xl hover:-translate-y-0.5">
            {/* Circular Mentor Icon in Soft Lilac */}
            <div className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-full bg-[#E5E0F8] text-[#5B46B5] ring-2 ring-white shadow-xs">
              <Presentation className="h-6 w-6 sm:h-7 sm:w-7" />
            </div>

            {/* Vertical Purple Bar & Mentor Details */}
            <div className="border-l-2 border-[#5B46B5] pl-3.5 sm:pl-4 space-y-0.5 min-w-0">
              <p className="font-display text-xs sm:text-sm font-extrabold text-[#5B46B5] tracking-wide">
                Guided By:
              </p>
              <h3 className="font-display text-sm sm:text-base lg:text-lg font-bold text-[#102A54] truncate">
                Dr. Vishwanath C Kagawade
              </h3>
              <div className="h-0.5 w-14 bg-[#5B46B5] rounded-full mt-1.5" />
            </div>
          </div>

          {/* Clear center space ensuring zero overlap with center title and subtitle */}
          <div className="hidden md:block flex-1" />

          {/* Extreme Bottom-Right Information Card: Team Members (Exact same vertical level) */}
          <div className="w-full md:w-auto md:min-w-[340px] lg:min-w-[380px] md:-mr-3 lg:-mr-6 rounded-[24px] sm:rounded-[28px] border border-white/80 bg-white/85 backdrop-blur-md p-3.5 sm:p-4.5 lg:p-5 shadow-lg shadow-black/5 flex items-start gap-3.5 sm:gap-4 transition-all hover:bg-white/95 hover:shadow-xl hover:-translate-y-0.5">
            {/* Circular Team Icon in Soft Lilac */}
            <div className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-full bg-[#E5E0F8] text-[#5B46B5] ring-2 ring-white shadow-xs mt-0.5">
              <Users className="h-6 w-6 sm:h-7 sm:w-7" />
            </div>

            {/* Vertical Purple Line & Team Members List */}
            <div className="border-l-2 border-[#5B46B5] pl-3.5 sm:pl-4 space-y-0.5 min-w-0 flex-grow">
              <p className="font-display text-xs sm:text-sm font-extrabold text-[#5B46B5] tracking-wide">
                Team Members:
              </p>
              <ul className="space-y-0.5 font-display text-xs sm:text-[13px] font-semibold text-[#102A54] leading-snug">
                <li className="hover:text-[#5B46B5] transition-colors">Ashwini R Giriyannavar</li>
                <li className="hover:text-[#5B46B5] transition-colors">Pallavi R Kencharaddi</li>
                <li className="hover:text-[#5B46B5] transition-colors">Shraddha U Adahalli</li>
                <li className="hover:text-[#5B46B5] transition-colors">Vijeta Myageri</li>
              </ul>
              <div className="h-0.5 w-14 bg-[#5B46B5] rounded-full mt-1.5" />
            </div>
          </div>

        </div>

      </main>

      {/* Clean Academic Institutional Footer */}
      <footer className="relative z-10 w-full py-1 sm:py-1.5 px-4 text-center text-[10px] sm:text-[11px] font-semibold text-[#102A54]/80 shrink-0">
        <span>Basaveshwar Engineering College, Bagalkote · Department of Artificial Intelligence & Machine Learning</span>
      </footer>
      </div>

      {/* DEPARTMENT SELECTION MODAL (Opened via "Departments" in top right) */}
      {showDeptModal && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowDeptModal(false);
          }}
        >
          <div className="relative w-full max-w-3xl rounded-3xl border border-slate-200 bg-white p-6 sm:p-7 shadow-2xl max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-2xl bg-[#5B46B5]/10 flex items-center justify-center text-[#5B46B5]">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#5B46B5]">
                    Basaveshwar Engineering College, Bagalkote
                  </span>
                  <h3 className="font-display text-lg sm:text-xl font-black text-[#102A54]">
                    Academic Departments
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDeptModal(false)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                title="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Department Search & Filter */}
            <div className="py-3">
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={deptSearch}
                  onChange={(e) => setDeptSearch(e.target.value)}
                  placeholder="Search department by name or code (e.g., CSE, ISE, AIML)..."
                  className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-[#5B46B5] focus:outline-none transition"
                />
              </div>
            </div>

            {/* Department Cards Grid */}
            <div className="overflow-y-auto py-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pr-1">
              {filteredDepartments.map((dept) => (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() => handleSelectDeptAndContinue(dept.id)}
                  className="flex items-start gap-3 rounded-2xl border border-slate-200/90 p-3 text-left transition hover:border-[#5B46B5] hover:bg-[#F6F7F9] hover:shadow-sm group cursor-pointer"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[#5B46B5] group-hover:bg-[#102A54] group-hover:text-white transition">
                    <School className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase tracking-wider text-[#5B46B5]">
                        {dept.code}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-[#5B46B5] group-hover:translate-x-0.5 transition" />
                    </div>
                    <span className="block font-display text-xs font-bold text-[#102A54] leading-snug line-clamp-2 mt-0.5">
                      {dept.name}
                    </span>
                  </div>
                </button>
              ))}

              {filteredDepartments.length === 0 && (
                <div className="col-span-full py-8 text-center text-xs text-slate-500">
                  No departments found matching "{deptSearch}".
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="pt-3.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2.5">
              <span className="text-[11px] text-[#697586] text-center sm:text-left">
                Selecting a department opens the portal login with your branch pre-configured.
              </span>
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => setShowDeptModal(false)}
                  className="rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
                >
                  Back to Welcome
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectDeptAndContinue('all')}
                  className="rounded-xl bg-[#102A54] hover:bg-[#1A3A70] text-white px-4 py-1.5 text-xs font-bold transition shadow-xs"
                >
                  Sign In Directly →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
