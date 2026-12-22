'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Transaction = {
  id: string;
  type: 'deposit' | 'withdrawal';
  amount: number;
  status: 'pending' | 'accepted' | 'rejected';
  provider_name: string;
  account_name?: string;
  account_number?: string;
  screenshot_url?: string;
  created_at: string;
};

const STATUS_MAP: Record<string, { bg: string; text: string; border: string; label: string }> = {
  pending:  { bg: '#FFFBEB', text: '#D97706', border: '#FDE68A', label: 'Pending' },
  accepted: { bg: '#F0FDF4', text: '#059669', border: '#A7F3D0', label: 'Success' },
  rejected: { bg: '#FEF2F2', text: '#DC2626', border: '#FECACA', label: 'Rejected' },
};

function ArrowDownIcon({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" style={{ width: size, height: size }} fill="none" stroke={color} strokeWidth="2.5">
      <path d="M12 5v14M5 12l7 7 7-7" />
    </svg>
  );
}

function ArrowUpIcon({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" style={{ width: size, height: size }} fill="none" stroke={color} strokeWidth="2.5">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

function CheckIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 24 24" style={{ width: 12, height: 12 }} fill="none" stroke={color} strokeWidth="3">
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

function EyeIcon({ revealed }: { revealed: boolean }) {
  return (
    <svg viewBox="0 0 24 24" style={{ width: 17, height: 17 }} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
      {revealed
        ? <circle cx="12" cy="12" r="3" />
        : <><path d="M3 3l18 18" /><circle cx="12" cy="12" r="3" /></>}
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" style={{ width: 16, height: 16, transform: open ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }} fill="none" stroke="#94A3B8" strokeWidth="2.5">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function maskAccount(num?: string) {
  if (!num) return '';
  if (num.length <= 4) return '••••';
  return num.slice(0, 4) + ' ••••••';
}

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHrs < 24) return `${diffHrs}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function groupByDate(txns: Transaction[]) {
  const groups: Record<string, Transaction[]> = {};
  for (const t of txns) {
    const d = new Date(t.created_at);
    const now = new Date();
    let key: string;
    if (d.toDateString() === now.toDateString()) {
      key = 'Today';
    } else {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      key = d.toDateString() === yesterday.toDateString()
        ? 'Yesterday'
        : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }
    if (!groups[key]) groups[key] = [];
    groups[key].push(t);
  }
  return groups;
}

export default function TransactionsPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [txns, setTxns] = useState<Transaction[]>([]);
  const [filtered, setFiltered] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'all' | 'deposit' | 'withdrawal'>('withdrawal');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [revealedAcct, setRevealedAcct] = useState<string | null>(null);

  const totalDeposited = txns.filter(t => t.type === 'deposit' && t.status === 'accepted').reduce((s, t) => s + t.amount, 0);
  const totalWithdrawn = txns.filter(t => t.type === 'withdrawal' && t.status === 'accepted').reduce((s, t) => s + t.amount, 0);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!mounted) return;
    const userStr = localStorage.getItem('miraclbet_user');
    if (!userStr) { router.push('/login?redirect=/transactions'); return; }
    const user = JSON.parse(userStr);
    const API = process.env.NEXT_PUBLIC_API_URL || 'https://api.miraclbet.com:8443';
    fetch(`${API}/api/v1/transactions?user_id=${user.id}`)
      .then(r => r.json())
      .then(data => {
        const list = Array.isArray(data) ? data : [];
        setTxns(list);
        setFiltered(list);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [mounted, router]);

  useEffect(() => {
    if (activeTab === 'all') setFiltered(txns);
    else setFiltered(txns.filter(t => t.type === activeTab));
  }, [activeTab, txns]);

  const spinStyle = `@keyframes spin{to{transform:rotate(360deg)}}`;

  if (!mounted || loading) {
    return (
      <div style={{ minHeight: '100vh', background: '#F8FAFC', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '16px' }}>
        <style>{spinStyle}</style>
        <div style={{ width: '40px', height: '40px', border: '3px solid #E2E8F0', borderTop: '3px solid #F59E0B', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
        <div style={{ color: '#94A3B8', fontSize: '14px', fontWeight: 500 }}>Loading transactions...</div>
      </div>
    );
  }

  const groups = groupByDate(filtered);
  const groupKeys = Object.keys(groups);

  const tabs: { key: 'all' | 'deposit' | 'withdrawal'; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'deposit', label: 'Deposits' },
    { key: 'withdrawal', label: 'Withdrawals' },
  ];

  return (
    <div style={{ minHeight: '100vh', background: '#F1F5F9', paddingBottom: '96px' }}>
      <style>{spinStyle}</style>

      {/* ── HEADER ── */}
      <div style={{ background: 'linear-gradient(180deg,#0F172A 0%,#1E293B 100%)', padding: '18px 20px 20px', position: 'sticky', top: '56px', zIndex: 10, boxShadow: '0 4px 16px rgba(15,23,42,0.25)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button onClick={() => router.push('/')} style={{ background: 'rgba(255,255,255,0.08)', border: 'none', cursor: 'pointer', color: '#CBD5E1', padding: '8px', borderRadius: '12px', display: 'flex' }}>
            <svg viewBox="0 0 24 24" style={{ width: 20, height: 20 }} fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <div>
            <h1 style={{ margin: 0, fontSize: '19px', fontWeight: 900, color: '#FFFFFF', letterSpacing: '-0.01em' }}>Transaction History</h1>
            <p style={{ margin: 0, fontSize: '12px', color: '#94A3B8', fontWeight: 500 }}>All your deposits & withdrawals</p>
          </div>
        </div>

        {/* ── SUMMARY CARDS ── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '16px' }}>
          <div style={{ background: 'rgba(255,255,255,0.98)', border: '1px solid #E2E8F0', borderTop: '3px solid #10B981', borderRadius: '16px', padding: '14px', boxShadow: '0 2px 10px rgba(0,0,0,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <div style={{ width: '30px', height: '30px', borderRadius: '10px', background: '#D1FAE5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ArrowDownIcon color="#059669" size={18} />
              </div>
              <span style={{ fontSize: '10px', color: '#059669', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Deposited</span>
            </div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#0F172A', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{totalDeposited.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '4px', fontWeight: 600 }}>Br total received</div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.98)', border: '1px solid #E2E8F0', borderTop: '3px solid #F59E0B', borderRadius: '16px', padding: '14px', boxShadow: '0 2px 10px rgba(0,0,0,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <div style={{ width: '30px', height: '30px', borderRadius: '10px', background: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ArrowUpIcon color="#D97706" size={18} />
              </div>
              <span style={{ fontSize: '10px', color: '#D97706', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Withdrawn</span>
            </div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#0F172A', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{totalWithdrawn.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
            <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '4px', fontWeight: 600 }}>Br total sent out</div>
          </div>
        </div>
      </div>

      {/* ── FILTER TABS (segmented control) ── */}
      <div style={{ padding: '14px 16px 0' }}>
        <div style={{ display: 'flex', background: '#FFFFFF', border: '1.5px solid #E2E8F0', borderRadius: '16px', padding: '5px', gap: '4px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
          {tabs.map(tab => {
            const isActive = activeTab === tab.key;
            return (
              <button key={tab.key} onClick={() => setActiveTab(tab.key)} style={{
                flex: 1, padding: '11px 4px', borderRadius: '12px', fontSize: '13px', fontWeight: 800, border: 'none', cursor: 'pointer',
                background: isActive ? '#0F172A' : 'transparent',
                color: isActive ? '#FFFFFF' : '#64748B',
                boxShadow: isActive ? '0 3px 10px rgba(15,23,42,0.25)' : 'none',
                transition: 'all 0.15s ease',
              }}>
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── TRANSACTION LIST ── */}
      <div style={{ padding: '14px 16px' }}>
        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '56px 24px', background: '#FFFFFF', borderRadius: '20px', border: '2px dashed #E2E8F0', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
            <div style={{ fontSize: '48px', marginBottom: '14px' }}>📋</div>
            <div style={{ fontSize: '17px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>No transactions yet</div>
            <div style={{ fontSize: '13px', color: '#94A3B8', fontWeight: 500 }}>Your deposits and withdrawals will appear here</div>
          </div>
        ) : (
          groupKeys.map(dateKey => (
            <div key={dateKey}>
              {/* Date divider */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '8px 0 12px' }}>
                <div style={{ flex: 1, height: '1px', background: '#CBD5E1' }} />
                <span style={{ fontSize: '10px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.1em', background: '#FFFFFF', padding: '3px 12px', borderRadius: '20px', border: '1px solid #E2E8F0', boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}>{dateKey}</span>
                <div style={{ flex: 1, height: '1px', background: '#CBD5E1' }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {groups[dateKey].map(txn => {
                  const isDeposit = txn.type === 'deposit';
                  const statusStyle = STATUS_MAP[txn.status] ?? STATUS_MAP.pending;
                  const isExpanded = expandedId === txn.id;
                  const isRevealed = revealedAcct === txn.id;

                  return (
                    <div key={txn.id}
                      onClick={() => setExpandedId(isExpanded ? null : txn.id)}
                      style={{
                        background: '#FFFFFF',
                        borderRadius: '18px',
                        overflow: 'hidden',
                        border: `1.5px solid ${isExpanded ? (isDeposit ? '#6EE7B7' : '#FDE68A') : '#E2E8F0'}`,
                        cursor: 'pointer',
                        boxShadow: isExpanded ? (isDeposit ? '0 4px 16px rgba(16,185,129,0.12)' : '0 4px 16px rgba(245,158,11,0.12)') : '0 1px 4px rgba(0,0,0,0.05)',
                        transition: 'all 0.2s',
                      }}>

                      <div style={{ display: 'flex' }}>
                        <div style={{ width: '4px', background: isDeposit ? '#10B981' : '#F59E0B', flexShrink: 0 }} />

                        <div style={{ flex: 1, minWidth: 0 }}>
                          {/* Main row */}
                          <div style={{ padding: '14px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                            {/* Icon */}
                            <div style={{
                              width: '44px', height: '44px', borderRadius: '14px', flexShrink: 0,
                              background: isDeposit ? '#D1FAE5' : '#FEF3C7',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                              {isDeposit ? <ArrowDownIcon color="#059669" /> : <ArrowUpIcon color="#D97706" />}
                            </div>

                            {/* Text */}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A', marginBottom: '3px' }}>
                                {isDeposit ? 'Deposit' : 'Withdrawal'}
                              </div>
                              <div style={{ fontSize: '12px', color: '#94A3B8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>
                                {txn.provider_name} · {formatDate(txn.created_at)}
                              </div>
                            </div>

                            {/* Amount + Status */}
                            <div style={{ textAlign: 'right', flexShrink: 0, maxWidth: '38%' }}>
                              <div style={{ fontSize: '15px', fontWeight: 900, color: isDeposit ? '#059669' : '#D97706', marginBottom: '5px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                                {isDeposit ? '+' : '-'}{Number(txn.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </div>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 9px', borderRadius: '20px', fontSize: '10px', fontWeight: 800, background: statusStyle.bg, color: statusStyle.text, border: `1px solid ${statusStyle.border}`, whiteSpace: 'nowrap' }}>
                                {statusStyle.label === 'Success' && <CheckIcon color={statusStyle.text} />}
                                {statusStyle.label}
                              </div>
                            </div>
                          </div>

                          {/* Expanded details — everything visible, never clipped */}
                          {isExpanded && (
                            <div style={{ padding: '2px 16px 14px', borderTop: '1px solid #F1F5F9', background: isDeposit ? '#FBFDFC' : '#FFFEFA' }}>
                              <div style={{ height: '10px' }} />
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                                  <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700, flexShrink: 0 }}>Type</span>
                                  <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A', textTransform: 'capitalize', textAlign: 'right', minWidth: 0, wordBreak: 'break-word' }}>{txn.type}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                                  <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700, flexShrink: 0 }}>Provider</span>
                                  <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A', textAlign: 'right', minWidth: 0, wordBreak: 'break-word', flex: 1 }}>{txn.provider_name}</span>
                                </div>
                                {txn.account_name && (
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                                    <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700, flexShrink: 0 }}>Account Name</span>
                                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A', textAlign: 'right', minWidth: 0, wordBreak: 'break-word', flex: 1 }}>{txn.account_name}</span>
                                  </div>
                                )}
                                {txn.account_number && (
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                                    <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700, flexShrink: 0 }}>Account Number</span>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', textAlign: 'right' }}>
                                      <span style={{ fontSize: '13px', fontWeight: 800, color: '#2563EB', wordBreak: 'break-all', maxWidth: '64%', textAlign: 'right', letterSpacing: isRevealed ? '0.02em' : '0' }}>{isRevealed ? txn.account_number : maskAccount(txn.account_number)}</span>
                                      <button
                                        onClick={(e) => { e.stopPropagation(); setRevealedAcct(isRevealed ? null : txn.id); }}
                                        style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', cursor: 'pointer', color: '#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '5px', borderRadius: '8px', flexShrink: 0 }}
                                        aria-label="Toggle account number"
                                      >
                                        <EyeIcon revealed={isRevealed} />
                                      </button>
                                    </span>
                                  </div>
                                )}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                                  <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700, flexShrink: 0 }}>Status</span>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '13px', fontWeight: 800, color: statusStyle.text }}>{statusStyle.label === 'Success' && <CheckIcon color={statusStyle.text} />}{statusStyle.label}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                                  <span style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700, flexShrink: 0 }}>Date & Time</span>
                                  <span style={{ fontSize: '12px', color: '#64748B', fontWeight: 600 }}>{new Date(txn.created_at).toLocaleString()}</span>
                                </div>
                                {txn.screenshot_url && (
                                  <div style={{ marginTop: '4px' }}>
                                    <div style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 700, marginBottom: '8px' }}>Payment Proof</div>
                                    <img src={txn.screenshot_url} alt="Receipt" style={{ width: '100%', maxHeight: '180px', objectFit: 'cover', borderRadius: '12px', border: '1px solid #E2E8F0' }} />
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Expand hint chevron (only when collapsed) */}
                          {!isExpanded && (
                            <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: '8px' }}>
                              <ChevronIcon open={false} />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
