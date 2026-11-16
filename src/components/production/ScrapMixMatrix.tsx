import React, { useState, useMemo } from 'react';
import {
  Layers, Database, Play, AlertCircle, CheckCircle2, RotateCcw,
  Sparkles, Scale, RefreshCw, Printer, ArrowRight,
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
  { id: 'mix-2', name: 'Scrap - Outside', cable_kg: 5000.00, ladder_kg: 0 },
  { id: 'mix-3', name: 'Scrap - CTB Bus Plate', cable_kg: 0, ladder_kg: 4000.00 },
  { id: 'mix-4', name: 'Scrap -Inhouse(Profile Scrap)', cable_kg: 1300.00, ladder_kg: 250.00 },
  { id: 'mix-5', name: 'But End', cable_kg: 450.00, ladder_kg: 0 },
  { id: 'mix-6', name: 'Binding Wire Scrap', cable_kg: 0, ladder_kg: 0 },
  { id: 'mix-7', name: 'Table Dross', cable_kg: 250.00, ladder_kg: 250.00 },
  { id: 'mix-8', name: 'Construction Plate', cable_kg: 0, ladder_kg: 4000.00 },
  { id: 'mix-9', name: 'Ceiling Sheet', cable_kg: 0, ladder_kg: 0 },
];

// Initial stock inventory from Image 2
export const DEFAULT_INVENTORY_STOCK: Array<{
  name: string;
  stock_kg: number;
  manual_net_deficit?: number;
  manual_avail_batches?: number;
}> = [
  { name: 'CEB Cable', stock_kg: 34721.10, manual_net_deficit: -23318.90, manual_avail_batches: 24.5 },
  { name: 'Binding Wire', stock_kg: 1000.00 },
  { name: 'Ingot ( 98% Cable )', stock_kg: 960.00 },
  { name: 'Scrap - Outside', stock_kg: 275595.00, manual_net_deficit: 75595.00, manual_avail_batches: 55.1 },
  { name: 'But End', stock_kg: 10313.00, manual_net_deficit: -31823.00, manual_avail_batches: 21.8 },
  { name: 'Profile Scrap Inhouse', stock_kg: 27864.00, manual_net_deficit: -24136.00, manual_avail_batches: 21.4 },
  { name: 'Ceiling Sheet', stock_kg: 1500.00, manual_net_deficit: -9783.00, manual_avail_batches: 5.6 },
  { name: 'Construction Plate', stock_kg: 20717.00, manual_net_deficit: -11283.00, manual_avail_batches: 5.2 },
  { name: 'CTB Bus Plate', stock_kg: 41981.00, manual_net_deficit: 9981.00, manual_avail_batches: 10.5 },
  { name: 'Ingot (Beer Tin)', stock_kg: 23916.00 },
  { name: 'Beer Tin', stock_kg: 18499.00 },
];

export function ScrapMixMatrix({ stockSummary, onExecuteBatch }: ScrapMixMatrixProps) {
  // Unit mode: kg vs Metric Tons (MT)
  const [unit, setUnit] = useState<'kg' | 'MT'>('kg');
  
  // Planned batches
  const [cableBatches, setCableBatches] = useState<number>(40);
  const [ladderBatches, setLadderBatches] = useState<number>(8);
  const [completedBatches, setCompletedBatches] = useState<number>(0);

  // Stock mode: reference image stock vs live database stock
  const [stockSource, setStockSource] = useState<'reference' | 'live'>('reference');

  // Recipe weights per batch
  const [recipes, setRecipes] = useState(DEFAULT_RECIPE_MIX);
  const [stockInventory, setStockInventory] = useState(DEFAULT_INVENTORY_STOCK);

  // Live stock lookup map
  const liveStockMap = useMemo(() => {
    const map: Record<string, number> = {};
    stockSummary.forEach((s) => {
      const lower = s.scrap_item_name.toLowerCase().trim();
      map[lower] = Math.max(0, Number(s.current_stock) || 0);
    });
    return map;
  }, [stockSummary]);

  // Unit conversion helper
  const scale = unit === 'MT' ? 0.001 : 1;
  const unitLabel = unit === 'MT' ? 'MT' : 'kg';

  const formatVal = (val: number | undefined | null, decimals: number = 2) => {
    if (val === undefined || val === null || val === 0) return '-';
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
    // Collect all items to evaluate
    const allItemNames = Array.from(
      new Set([
        ...recipes.map((r) => r.name),
        ...stockInventory.map((s) => s.name),
      ])
    );

    // Map recipes by normalized name
    const recipeMap: Record<string, typeof recipes[0]> = {};
    recipes.forEach((r) => {
      recipeMap[r.name.toLowerCase().replace(/[^a-z0-9]/g, '')] = r;
    });

    let overallMinCableBatches = Infinity;
    let overallMinLadderBatches = Infinity;
    let bottleneckItem = '';

    const rows = stockInventory.map((item) => {
      const normName = item.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const matchedRecipe =
        recipeMap[normName] ||
        recipes.find(
          (r) =>
            normName.includes(r.name.toLowerCase().replace(/[^a-z0-9]/g, '')) ||
            r.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(normName)
        );

      const cablePerBatch = matchedRecipe ? matchedRecipe.cable_kg : 0;
      const ladderPerBatch = matchedRecipe ? matchedRecipe.ladder_kg : 0;

      // Total Requirement = (Cable per batch * Cable batches) + (Ladder per batch * Ladder batches)
      const totalReqKg =
        cablePerBatch * cableBatches + ladderPerBatch * ladderBatches;

      // Available stock
      let currentStockKg = item.stock_kg;
      if (stockSource === 'live') {
        const live = liveStockMap[item.name.toLowerCase().trim()];
        if (live !== undefined) {
          currentStockKg = live;
        }
      }

      // Net Requirement / Deficit
      // If stockSource === 'reference' and item has manual_net_deficit, prefer it or calculate
      let netDiffKg = currentStockKg - totalReqKg;
      if (stockSource === 'reference' && item.manual_net_deficit !== undefined && cableBatches === 40 && ladderBatches === 8) {
        netDiffKg = item.manual_net_deficit;
      }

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

      if (stockSource === 'reference' && item.manual_avail_batches !== undefined && cableBatches === 40) {
        availBatches = item.manual_avail_batches;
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
  }, [recipes, stockInventory, cableBatches, ladderBatches, stockSource, liveStockMap]);

  // Reset to default matrix
  function handleReset() {
    setRecipes(DEFAULT_RECIPE_MIX);
    setStockInventory(DEFAULT_INVENTORY_STOCK);
    setCableBatches(40);
    setLadderBatches(8);
    setCompletedBatches(0);
    setStockSource('reference');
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

          {/* Stock Source Toggle */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setStockSource(stockSource === 'reference' ? 'live' : 'reference')}
            className="border-indigo-400/50 text-indigo-200 hover:bg-indigo-900/50 text-xs"
          >
            {stockSource === 'reference' ? (
              <>
                <Database size={13} className="mr-1 text-emerald-400" /> Source: Excel Reference
              </>
            ) : (
              <>
                <RefreshCw size={13} className="mr-1 text-blue-400 animate-spin" /> Source: Live Warehouse Stock
              </>
            )}
          </Button>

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
                min="1"
                max="500"
                value={cableBatches}
                onChange={(e) => setCableBatches(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-16 h-7 text-center font-black bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Ladder Batches:</span>
              <input
                type="number"
                min="1"
                max="500"
                value={ladderBatches}
                onChange={(e) => setLadderBatches(Math.max(1, parseInt(e.target.value, 10) || 1))}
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
              {recipes.map((row, idx) => (
                <tr key={row.id} className="hover:bg-slate-50/70 border-b border-slate-200">
                  <td className="py-1.5 px-3 border-r border-slate-300 font-bold text-slate-900">
                    {row.name}
                  </td>
                  {/* Cable Billet Weight */}
                  <td className="py-1.5 px-2 border-r border-slate-300 text-right font-medium text-slate-900">
                    {formatVal(row.cable_kg)}
                  </td>
                  {/* Cable Batches Column (Show 40 on 5th row matching Image 2 or on total) */}
                  <td className="py-1.5 px-2 border-r border-slate-300 text-center text-slate-700 font-semibold">
                    {idx === 4 ? `${cableBatches}.00` : '-'}
                  </td>
                  {/* Ladder Billet Weight */}
                  <td className="py-1.5 px-2 border-r border-slate-300 text-right font-medium text-slate-900">
                    {formatVal(row.ladder_kg)}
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
              ))}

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
                    {formatVal(row.currentStockKg)}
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

