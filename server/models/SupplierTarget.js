import mongoose from 'mongoose';

const supplierTargetSchema = new mongoose.Schema(
  {
    supplier_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
      required: true,
    },
    scrap_item_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScrapItem',
      default: null,
    },
    scrap_item_ids: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ScrapItem' }],
      default: [],
    },
    target_kg: {
      type: Number,
      required: true,
    },
    target_tiers: {
      type: [
        {
          threshold_kg: { type: Number, required: true },
          rate_per_kg: { type: Number, required: true },
        },
      ],
      default: [],
    },
    item_price: {
      type: Number,
      default: 0,
    },
    one_to_one_condition: {
      enabled: { type: Boolean, default: false },
      paired_scrap_item_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ScrapItem',
        default: null,
      },
      matched_price: { type: Number, default: 0 },
      unmatched_price: { type: Number, default: 0 },
    },
    period_month: {
      type: String,
      required: true,
    },
    start_date: {
      type: Date,
      default: null,
    },
    end_date: {
      type: Date,
      default: null,
    },
    target_price: {
      type: Number,
      default: 0,
    },
    payment_status: {
      type: String,
      enum: ['pending', 'paid'],
      default: 'pending',
    },
    notes: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const SupplierTarget = mongoose.models.SupplierTarget || mongoose.model('SupplierTarget', supplierTargetSchema);

