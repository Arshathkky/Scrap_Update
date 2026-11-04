import { useState, useEffect, useMemo } from 'react';
import { Plus, Trash2, Calculator, ArrowDown, Sparkles } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Field } from '@/components/ui/Form';
import { PartWeightItem } from '@/lib/types';
import { formatWeight } from '@/lib/utils';

interface MultiPartWeighingModalProps {
  open: boolean;
  onClose: () => void;
  itemName: string;
  initialParts?: PartWeightItem[] | null;
  initialDeduction?: number;
  onApply: (finalWeight: number, parts: PartWeightItem[], overallDeduction: number) => void;
}

export function MultiPartWeighingModal({
  open,
  onClose,
  itemName,
  initialParts,
  initialDeduction = 0,
  onApply,
}: MultiPartWeighingModalProps) {
  const [parts, setParts] = useState<Array<{ id: string; gross: string; deduction: string }>>([]);
  const [overallDeduction, setOverallDeduction] = useState<string>(initialDeduction ? String(initialDeduction) : '0');
  const [quickPaste, setQuickPaste] = useState<string>('');
  const [quickPartsCount, setQuickPartsCount] = useState<string>('13');

  useEffect(() => {
    if (open) {
      if (initialParts && initialParts.length > 0) {
        setParts(
          initialParts.map((p, idx) => ({
            id: p.id || `part-${idx + 1}-${Date.now()}`,
            gross: String(p.gross_weight),
            deduction: String(p.deduction || 0),
          }))
        );
      } else {
        // Default to 1 empty part
        setParts([{ id: `part-1-${Date.now()}`, gross: '', deduction: '0' }]);
      }
      setOverallDeduction(initialDeduction ? String(initialDeduction) : '0');
      setQuickPaste('');
    }
  }, [open, initialParts, initialDeduction]);

  // Calculate totals
  const totals = useMemo(() => {
    let grossSum = 0;
    let partDeductionsSum = 0;

    parts.forEach((p) => {
      const g = parseFloat(p.gross) || 0;
      const d = parseFloat(p.deduction) || 0;
      grossSum += g;
      partDeductionsSum += d;
    });

    const overallD = parseFloat(overallDeduction) || 0;
    const totalDeduction = partDeductionsSum + overallD;
    const netWeight = Math.max(0, grossSum - totalDeduction);

    return {
      grossSum,
      partDeductionsSum,
      overallD,
      totalDeduction,
      netWeight,
      count: parts.filter((p) => (parseFloat(p.gross) || 0) > 0).length,
    };
  }, [parts, overallDeduction]);

  function addPart() {
    setParts([...parts, { id: `part-${parts.length + 1}-${Date.now()}`, gross: '', deduction: '0' }]);
  }

  function removePart(idx: number) {
    if (parts.length === 1) {
      setParts([{ id: `part-1-${Date.now()}`, gross: '', deduction: '0' }]);
      return;
    }
    setParts(parts.filter((_, i) => i !== idx));
  }

  function updatePart(idx: number, field: 'gross' | 'deduction', val: string) {
    setParts(parts.map((p, i) => (i === idx ? { ...p, [field]: val } : p)));
  }

  function handleCreateParts() {
    const count = parseInt(quickPartsCount, 10);
    if (!count || count <= 0) return;
    const newParts = Array.from({ length: count }, (_, i) => ({
      id: `part-${i + 1}-${Date.now()}`,
      gross: '',
      deduction: '0',
    }));
    setParts(newParts);
  }

  function handleApplyQuickPaste() {
    if (!quickPaste.trim()) return;
    // Split by commas, spaces, or newlines
    const numbers = quickPaste
      .split(/[\s,;\n\t]+/)
      .map((s) => parseFloat(s.trim()))
      .filter((n) => !isNaN(n) && n > 0);

    if (numbers.length > 0) {
      const newParts = numbers.map((num, i) => ({
        id: `part-${i + 1}-${Date.now()}`,
        gross: String(num),
        deduction: '0',
      }));
      setParts(newParts);
      setQuickPaste('');
    }
  }

  function handleSave() {
    const formattedParts: PartWeightItem[] = parts
      .filter((p) => (parseFloat(p.gross) || 0) > 0)
      .map((p, idx) => {
        const g = parseFloat(p.gross) || 0;
        const d = parseFloat(p.deduction) || 0;
        return {
          id: p.id,
          part_number: idx + 1,
          gross_weight: g,
          deduction: d,
          net_weight: Math.max(0, g - d),
        };
      });

    const netFinal = totals.netWeight;
    const overallD = parseFloat(overallDeduction) || 0;

    onApply(netFinal, formattedParts, overallD);
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Multi-Part Scale Weighing: ${itemName || 'Scrap Item'}`}
      subtitle="Break down total scrap weight into multiple scale batches (e.g. 13 parts) with optional less amounts/tare deductions."
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={totals.count === 0}>
            Apply Net Weight: {formatWeight(totals.netWeight)}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Quick Tools */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Sparkles size={14} className="text-blue-600" />
            <span>Quick Batch Tools</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {/* Set Part Count */}
            <div className="flex items-center gap-2">
              <span className="text-slate-600">Create parts:</span>
              <Input
                type="number"
                min="1"
                max="50"
                value={quickPartsCount}
                onChange={(e) => setQuickPartsCount(e.target.value)}
                className="w-20 h-8 text-xs"
              />
              <Button variant="secondary" size="sm" onClick={handleCreateParts}>
                Set Parts
              </Button>
            </div>

            {/* Quick Paste */}
            <div className="flex items-center gap-2">
              <Input
                type="text"
                placeholder="Paste weights: 190, 205, 185..."
                value={quickPaste}
                onChange={(e) => setQuickPaste(e.target.value)}
                className="flex-1 h-8 text-xs"
              />
              <Button variant="secondary" size="sm" onClick={handleApplyQuickPaste} disabled={!quickPaste.trim()}>
                Parse
              </Button>
            </div>
          </div>
        </div>

        {/* Parts Table */}
        <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-slate-600 text-xs font-semibold">
              <tr>
                <th className="px-3 py-2 text-left w-16">Part #</th>
                <th className="px-3 py-2 text-left">Gross Weight (kg)</th>
                <th className="px-3 py-2 text-left">Tare / Less Amount (kg)</th>
                <th className="px-3 py-2 text-right">Net Weight (kg)</th>
                <th className="px-3 py-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {parts.map((p, idx) => {
                const g = parseFloat(p.gross) || 0;
                const d = parseFloat(p.deduction) || 0;
                const net = Math.max(0, g - d);
                return (
                  <tr key={p.id} className="hover:bg-slate-50/50">
                    <td className="px-3 py-1.5 font-medium text-slate-700 text-xs">Part {idx + 1}</td>
                    <td className="px-3 py-1.5">
                      <Input
                        type="number"
                        step="0.001"
                        placeholder="0.000"
                        value={p.gross}
                        onChange={(e) => updatePart(idx, 'gross', e.target.value)}
                        className="h-8 text-sm"
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <Input
                        type="number"
                        step="0.001"
                        placeholder="0.000"
                        value={p.deduction}
                        onChange={(e) => updatePart(idx, 'deduction', e.target.value)}
                        className="h-8 text-sm"
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right font-semibold text-slate-900 text-xs">
                      {formatWeight(net)}
                    </td>
                    <td className="px-3 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => removePart(idx)}
                        className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        title="Remove part"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex justify-between items-center">
          <Button variant="outline" size="sm" onClick={addPart}>
            <Plus size={16} /> Add Another Part
          </Button>

          <span className="text-xs text-slate-500">
            {totals.count} valid parts entered
          </span>
        </div>

        {/* Overall Deduction */}
        <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-amber-900">Total Scrap Less Amount / Deduction (kg)</p>
            <p className="text-xs text-amber-700">
              Apply overall deduction (e.g. moisture, dirt, or platform deduction) across the full batch
            </p>
          </div>
          <div className="w-36">
            <Input
              type="number"
              step="0.001"
              value={overallDeduction}
              onChange={(e) => setOverallDeduction(e.target.value)}
              placeholder="0.000"
              className="bg-white text-right font-medium"
            />
          </div>
        </div>

        {/* Live Summary Card */}
        <div className="bg-slate-900 text-white p-4 rounded-xl space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Weighing Calculation Summary</p>
          <div className="grid grid-cols-3 gap-3 pt-1">
            <div>
              <p className="text-xs text-slate-400">Gross Parts Total</p>
              <p className="text-base font-bold text-white">{formatWeight(totals.grossSum)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Total Deductions (Less Amount)</p>
              <p className="text-base font-bold text-amber-400">-{formatWeight(totals.totalDeduction)}</p>
            </div>
            <div>
              <p className="text-xs text-emerald-400 font-medium">Net Final Weight</p>
              <p className="text-lg font-black text-emerald-400">{formatWeight(totals.netWeight)}</p>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

