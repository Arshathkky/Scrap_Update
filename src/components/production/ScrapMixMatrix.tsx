import React, { useState, useMemo } from 'react';
import {
  Layers, Database, Play, AlertCircle, RotateCcw, Printer,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { StockSummary } from '@/lib/types';

export interface ScrapMixMatrixProps {
  stockSummary: StockSummary[];
  onExecuteBatch?: (recipeName: string, batchesCount: number, items: Array<{ name: string; qty: number }>) => void;
}

// Default scrap recipe mix per 8,500 kg batch (Exact figures from Image 2)
export const DEFAULT_RECIPE_MIX = [
  { id: 'mix-1', name: 'CEB Cable', cable_kg: 1500.00, ladder_kg: 0 },
  { id: 'mix-2', name: 'Profile', cable_kg: 5000.00, ladder_kg: 0 },
  { id: 'mix-3', name: 'Scrap - CTB Bus Plate', cable_kg: 0, ladder_kg: 4000.00 },
  { id: 'mix-4', name: 'Scrap -Inhouse(Profile Scrap)', cable_kg: 1300.00, ladder_kg: 250.00 },
  { id: 'mix-5', name: 'But End', cable_kg: 450.00, ladder_kg: 0 },
  { id: 'mix-6', name: 'Binding Wire Scrap', cable_kg: 0, ladder_kg: 0 },
  { id: 'mix-7', name: 'Table Dross', cable_kg: 250.00, ladder_kg: 250.00 },
  { id: 'mix-8', name: 'Construction Plate', cable_kg: 0, ladder_kg: 4000.00 },
  { id: 'mix-9', name: 'Ceiling Sheet', cable_kg: 0, ladder_kg: 0 },
];

function normalizeMaterialName(name: string) {
  const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalized === 'scrapoutside') return 'profile';
  return normalized;
}

export function ScrapMixMatrix({ stockSummary, onExecuteBatch }: ScrapMixMatrixProps) {
  // Unit mode: kg vs Metric Tons (MT)
  const [unit, setUnit] = useState<'kg' | 'MT'>('kg');
  
  // Planned batches
  const [cableBatches, setCableBatches] = useState<number>(40);
  const [ladderBatches, setLadderBatches] = useState<number>(8);
  const [completedBatches, setCompletedBatches] = useState<number>(0);

  // Recipe weights per batch
  const [recipes, setRecipes] = useState(DEFAULT_RECIPE_MIX);
  const [addMaterialName, setAddMaterialName] = useState<string>('');

  function updateRecipeWeight(id: string, field: 'cable_kg' | 'ladder_kg', value: number) {
    setRecipes((current) =>
      current.map((row) => (row.id === id ? { ...row, [field]: Math.max(0, value) } : row)),
    );
  }

  function handleAddSubstituteMaterial() {
    const name = addMaterialName.trim();
    if (!name) return;
    if (recipes.some((r) => normalizeMaterialName(r.name) === normalizeMaterialName(name))) {
      setAddMaterialName('');
      return;
    }
    setRecipes((current) => [
      ...current,
      { id: `mix-custom-${Date.now()}`, name, cable_kg: 0, ladder_kg: 0 },
    ]);
    setAddMaterialName('');
  }
  const stockInventory = useMemo(() => {
    const names = new Map<string, string>();
    recipes.forEach((recipe) => names.set(normalizeMaterialName(recipe.name), recipe.name));
    stockSummary.forEach((stock) => {
      names.set(normalizeMaterialName(stock.scrap_item_name), stock.scrap_item_name);
    });
    return Array.from(names.values()).map((name) => ({ name }));
  }, [recipes, stockSummary]);

  // Stock is read only from the current inventory summary.
  const liveStockMap = useMemo(() => {
    const map: Record<string, number> = {};
    stockSummary.forEach((s) => {
      map[normalizeMaterialName(s.scrap_item_name)] = Math.max(0, Number(s.current_stock) || 0);
    });
    return map;
  }, [stockSummary]);

  // Unit conversion helper
  const scale = unit === 'MT' ? 0.001 : 1;
  const unitLabel = unit === 'MT' ? 'MT' : 'kg';

  const formatVal = (val: number | undefined | null, decimals: number = 2, showZero = false) => {
    if (val === undefined || val === null || (val === 0 && !showZero)) return '-';
    const scaledVal = val * scale;
    return scaledVal.toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  };

  // Top Table Batch Weight Totals
  const totalCableBatchWeight = useMemo(() => {
    return recipes.reduce((sum, r) => sum + (r.cable_kg || 0), 0);
  }, [recipes]);

  const totalLadderBatchWeight = useMemo(() => {
    return recipes.reduce((sum, r) => sum + (r.ladder_kg || 0), 0);
  }, [recipes]);

  // Bottom Table: Material Requirement, Stock Availability, Net Deficit & Available Batches
  const availabilityMatrix = useMemo(() => {
    // Map recipes by normalized name
    const recipeMap: Record<string, typeof recipes[0]> = {};
    recipes.forEach((r) => {
      recipeMap[normalizeMaterialName(r.name)] = r;
    });

    let overallMinCableBatches = Infinity;
    let overallMinLadderBatches = Infinity;
    let bottleneckItem = '';

    const rows = stockInventory.map((item) => {
      const normName = normalizeMaterialName(item.name);
      const matchedRecipe = recipeMap[normName];

      const cablePerBatch = matchedRecipe ? matchedRecipe.cable_kg : 0;
      const ladderPerBatch = matchedRecipe ? matchedRecipe.ladder_kg : 0;

      // Total Requirement = (Cable per batch * Cable batches) + (Ladder per batch * Ladder batches)
      const totalReqKg =
        cablePerBatch * cableBatches + ladderPerBatch * ladderBatches;

      const currentStockKg = liveStockMap[normName] ?? 0;

      // Net Requirement / Deficit
      const netDiffKg = currentStockKg - totalReqKg;

      // Available Batch Qty (how many batches this material supports)
      let availBatches = 0;
      if (cablePerBatch > 0) {
        availBatches = currentStockKg / cablePerBatch;
        if (availBatches < overallMinCableBatches) {
          overallMinCableBatches = availBatches;
          bottleneckItem = item.name;
        }
      } else if (ladderPerBatch > 0) {
        availBatches = currentStockKg / ladderPerBatch;
        if (availBatches < overallMinLadderBatches) {
          overallMinLadderBatches = availBatches;
          bottleneckItem = item.name;
        }
      }

      return {
        name: item.name,
        totalReqKg,
        currentStockKg,
        netDiffKg,
        isDeficit: netDiffKg < 0,
        availBatches,
        hasRequirement: totalReqKg > 0,
      };
    });

    const safeCableBatches = overallMinCableBatches === Infinity ? 0 : Math.floor(overallMinCableBatches);

    return {
      rows,
      safeCableBatches,
      bottleneckItem,
    };
  }, [recipes, stockInventory, cableBatches, ladderBatches, liveStockMap]);

  // Reset to default matrix
  function handleReset() {
    setRecipes(DEFAULT_RECIPE_MIX);
    setCableBatches(40);
    setLadderBatches(8);
    setCompletedBatches(0);
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & Control Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-5 rounded-2xl text-white shadow-md">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-300">
              <Layers size={20} />
            </span>
            <h3 className="text-xl font-bold tracking-tight">Scrap Mix for All Types of Billets</h3>
          </div>
          <p className="text-xs text-indigo-200/80 mt-1">
            Standard scrap recipe formulations, planned batch schedule, and live stock requirement vs availability matrix.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Unit Toggle: kg vs MT */}
          <div className="flex items-center bg-white/10 rounded-lg p-0.5 border border-white/20 text-xs">
            <button
              onClick={() => setUnit('kg')}
              className={`px-3 py-1 rounded-md font-bold transition-all ${
                unit === 'kg' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:text-white'
              }`}
            >
              Kilograms (kg)
            </button>
            <button
              onClick={() => setUnit('MT')}
              className={`px-3 py-1 rounded-md font-bold transition-all ${
                unit === 'MT' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:text-white'
              }`}
            >
              Metric Tons (MT)
            </button>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-900/30 px-2.5 py-1.5 text-xs font-semibold text-emerald-200">
            <Database size={13} /> Live Warehouse Stock
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={handleReset}
            className="border-slate-600 text-slate-300 hover:bg-slate-800 text-xs"
          >
            <RotateCcw size={13} className="mr-1" /> Reset
          </Button>

          <Button
            size="sm"
            onClick={() => window.print()}
            className="bg-white/10 hover:bg-white/20 text-white text-xs border border-white/20"
          >
            <Printer size={13} className="mr-1" /> Print
          </Button>
        </div>
      </div>

      {/* SECTION 1: TOP TABLE - SCRAP MIX FOR ALL TYPE OF BILLETS */}
      <Card
        title="Billet Batch Scrap Formulation & Production Schedule"
        subtitle="Standard batch mix composition per 8,500 kg melt"
        action={
          <div className="flex items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Cable Batches:</span>
              <input
                type="number"
                min="0"
                max="500"
                value={cableBatches}
                onChange={(e) => setCableBatches(Math.max(0, parseInt(e.target.value, 10) || 0))}
                className="w-16 h-7 text-center font-black bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Ladder Batches:</span>
              <input
                type="number"
                min="0"
                max="500"
                value={ladderBatches}
                onChange={(e) => setLadderBatches(Math.max(0, parseInt(e.target.value, 10) || 0))}
                className="w-16 h-7 text-center font-black bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
              />
            </div>
          </div>
        }
      >
        <div className="overflow-x-auto text-xs">
          <table className="w-full border-collapse border border-slate-300">
            <thead>
              {/* Main Headers with light green shade matching Image 2 */}
              <tr className="bg-[#e2efda] text-slate-900 border-b-2 border-slate-400 font-bold text-center">
                <th className="py-2 px-3 border-r border-slate-300 text-left w-64">Input Material</th>
                <th colSpan={2} className="py-2 px-2 border-r border-slate-300 bg-[#c6e0b4]">Cable Billet</th>
                <th colSpan={2} className="py-2 px-2 border-r border-slate-300 bg-[#c6e0b4]">Ladder Billet</th>
                <th colSpan={2} className="py-2 px-2 bg-slate-200 text-slate-800">Actual Cable Billet</th>
              </tr>
              <tr className="bg-[#f2f8ee] text-slate-800 border-b border-slate-300 font-semibold text-right text-[11px]">
                <th className="py-1 px-3 border-r border-slate-300 text-left">Scrap Type</th>
                <th className="py-1 px-2 border-r border-slate-300">Weight ({unitLabel})</th>
                <th className="py-1 px-2 border-r border-slate-300 text-center">No. of Batches</th>
                <th className="py-1 px-2 border-r border-slate-300">Weight ({unitLabel})</th>
                <th className="py-1 px-2 border-r border-slate-300 text-center">No. of Batches</th>
                <th className="py-1 px-2 border-r border-slate-300 text-center">Completed Batches</th>
                <th className="py-1 px-2 text-center">Pending Batches</th>
              </tr>
            </thead>
            <tbody>
              {recipes.map((row, idx) => {
                const rowStock = liveStockMap[normalizeMaterialName(row.name)] ?? 0;
                return (
                <tr key={row.id} className="hover:bg-slate-50/70 border-b border-slate-200">
                  <td className="py-1.5 px-3 border-r border-slate-300 font-bold text-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span>{row.name}</span>
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${rowStock <= 0 ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-700'}`}>
                        Stock: {(rowStock * scale).toFixed(0)} {unitLabel}
                      </span>
                    </div>
                  </td>
                  {/* Cable Billet Weight (editable in kg) */}
                  <td className="py-1 px-2 border-r border-slate-300 text-right font-medium text-slate-900">
                    <input
                      type="number"
                      min="0"
                      step="10"
                      value={row.cable_kg}
                      onChange={(e) => updateRecipeWeight(row.id, 'cable_kg', parseFloat(e.target.value) || 0)}
                      aria-label={`${row.name} Cable weight kg`}
                      className="w-24 h-7 px-2 text-right font-semibold bg-white border border-slate-300 rounded text-slate-900 text-xs"
                    />
                  </td>
                  {/* Cable Batches Column */}
                  <td className="py-1.5 px-2 border-r border-slate-300 text-center text-slate-700 font-semibold">
                    {idx === 4 ? `${cableBatches}.00` : '-'}
                  </td>
                  {/* Ladder Billet Weight (editable in kg) */}
                  <td className="py-1 px-2 border-r border-slate-300 text-right font-medium text-slate-900">
                    <input
                      type="number"
                      min="0"
                      step="10"
                      value={row.ladder_kg}
                      onChange={(e) => updateRecipeWeight(row.id, 'ladder_kg', parseFloat(e.target.value) || 0)}
                      aria-label={`${row.name} Ladder weight kg`}
                      className="w-24 h-7 px-2 text-right font-semibold bg-white border border-slate-300 rounded text-slate-900 text-xs"
                    />
                  </td>
                  {/* Ladder Batches Column */}
                  <td className="py-1.5 px-2 border-r border-slate-300 text-center text-slate-700 font-semibold">
                    {idx === 4 ? `${ladderBatches}.00` : '-'}
                  </td>
                  {/* Actual Cable Billet: Completed */}
                  <td className="py-1.5 px-2 border-r border-slate-300 text-center text-slate-500 font-medium">
                    {idx === 4 ? (completedBatches > 0 ? `${completedBatches}.00` : '-') : '-'}
                  </td>
                  {/* Actual Cable Billet: Pending */}
                  <td className="py-1.5 px-2 text-center font-bold text-blue-700">
                    {idx === 4 ? `${Math.max(0, cableBatches - completedBatches)}.00` : '-'}
                  </td>
                </tr>
                );
              })}

              {/* TOTAL ROW matching Image 2 */}
              <tr className="bg-[#e2efda] font-black border-t-2 border-b-2 border-slate-400 text-slate-950">
                <td className="py-2 px-3 border-r border-slate-300 uppercase tracking-wider text-right font-black">
                  TOTAL
                </td>
                <td className="py-2 px-2 border-r border-slate-300 text-right font-black text-slate-900">
                  {formatVal(totalCableBatchWeight)}
                </td>
                <td className="py-2 px-2 border-r border-slate-300 text-center font-black">
                  {cableBatches}.00
                </td>
                <td className="py-2 px-2 border-r border-slate-300 text-right font-black text-slate-900">
                  {formatVal(totalLadderBatchWeight)}
                </td>
                <td className="py-2 px-2 border-r border-slate-300 text-center font-black">
                  {ladderBatches}.00
                </td>
                <td className="py-2 px-2 border-r border-slate-300 text-center text-slate-400 font-normal">
                  -
                </td>
                <td className="py-2 px-2 text-center text-blue-900 font-black">
                  {Math.max(0, cableBatches - completedBatches)}.00
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 text-xs">
          <span className="font-medium text-slate-600">Substitute / Add scrap item from stock:</span>
          <select
            value={addMaterialName}
            onChange={(e) => setAddMaterialName(e.target.value)}
            className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-800"
          >
            <option value="">Select scrap item...</option>
            {stockSummary
              .filter((s) => !recipes.some((r) => normalizeMaterialName(r.name) === normalizeMaterialName(s.scrap_item_name)))
              .map((s) => (
                <option key={s.scrap_item_id} value={s.scrap_item_name}>
                  {s.scrap_item_name} (Stock: {Number(s.current_stock || 0).toFixed(0)} kg)
                </option>
              ))}
          </select>
          <Button size="sm" variant="outline" onClick={handleAddSubstituteMaterial} disabled={!addMaterialName}>
            + Add to Mix
          </Button>
        </div>
      </Card>

      {/* SECTION 2: BOTTOM TABLE - STOCK REQUIREMENT VS CURRENT STOCK AVAILABILITY MATRIX */}
      <Card
        title={`Stock Requirement vs Current Stock Availability Matrix (${unitLabel})`}
        subtitle="Identifies deficit shortages (highlighted in red) to procure before target casting melts"
        action={
          <div className="flex items-center gap-2">
            <span className="text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-bold border border-slate-200">
              Planned Output: {formatVal(cableBatches * totalCableBatchWeight + ladderBatches * totalLadderBatchWeight)} {unitLabel}
            </span>
          </div>
        }
      >
        <div className="overflow-x-auto text-xs">
          <table className="w-full border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100 text-slate-900 border-b-2 border-slate-400 font-bold text-center">
                <th className="py-2.5 px-3 border-r border-slate-300 text-left w-64">Input Material</th>
                <th className="py-2.5 px-3 border-r border-slate-300 text-right w-44">
                  Total Material Requirement ({unitLabel})
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 text-right w-44">
                  Current Stock Availability ({unitLabel})
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 text-right w-44 bg-amber-50/60">
                  Net Material Requirement ({unitLabel})
                </th>
                <th className="py-2.5 px-3 text-right w-36 bg-blue-50/60">Available Batch Qty</th>
              </tr>
            </thead>
            <tbody>
              {availabilityMatrix.rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70 border-b border-slate-200">
                  {/* Material Name */}
                  <td className="py-1.5 px-3 border-r border-slate-300 font-bold text-slate-900">
                    {row.name}
                  </td>

                  {/* Total Requirement */}
                  <td className="py-1.5 px-3 border-r border-slate-300 text-right font-medium text-slate-900">
                    {formatVal(row.totalReqKg)}
                  </td>

                  {/* Current Stock Availability */}
                  <td className="py-1.5 px-3 border-r border-slate-300 text-right font-bold text-slate-950">
                    {formatVal(row.currentStockKg, 2, true)}
                  </td>

                  {/* Net Material Requirement (DEFICIT IN SOFT RED WITH PARENTHESES LIKE IMAGE 2) */}
                  <td
                    className={`py-1.5 px-3 border-r border-slate-300 text-right font-black ${
                      row.isDeficit
                        ? 'bg-[#fce4d6] text-[#c00000]' // Exact peach-red highlight from Image 2
                        : row.netDiffKg > 0
                        ? 'font-bold text-slate-900'
                        : 'text-slate-400'
                    }`}
                  >
                    {row.netDiffKg === 0 ? (
                      '-'
                    ) : row.isDeficit ? (
                      `(${formatVal(Math.abs(row.netDiffKg))})`
                    ) : (
                      formatVal(row.netDiffKg)
                    )}
                  </td>

                  {/* Available Batch Qty */}
                  <td className="py-1.5 px-3 text-right font-semibold text-slate-800 bg-slate-50/30">
                    {row.hasRequirement ? row.availBatches.toFixed(1) : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Bottleneck Alert Banner & Action */}
        <div className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-100 text-amber-800">
              <AlertCircle size={18} />
            </div>
            <div>
              <p className="font-bold text-slate-900">
                Inventory Sufficiency Status:
              </p>
              <p className="text-slate-600">
                You can run approximately <strong>{availabilityMatrix.safeCableBatches} full Cable Billet batches</strong> right now before running out of stock.
                Deficit items marked in <span className="font-bold text-[#c00000] bg-[#fce4d6] px-1 rounded">red</span> require urgent procurement.
              </p>
            </div>
          </div>

          {onExecuteBatch && (
            <Button
              size="sm"
              onClick={() => {
                onExecuteBatch(
                  'Cable Billet Mix',
                  1,
                  recipes.map((r) => ({ name: r.name, qty: r.cable_kg }))
                );
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs whitespace-nowrap"
            >
              <Play size={14} className="mr-1" /> Load 1 Batch to Furnace
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

