import mongoose from 'mongoose';

const supplierItemPriceSchema = new mongoose.Schema(
  {
    supplier_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
      required: true,
    },
    scrap_item_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScrapItem',
      required: true,
    },
    price_per_kg: {
      type: Number,
      required: true,
      min: 0,
    },
    effective_from: {
      type: Date,
      required: true,
    },
    effective_to: {
      type: Date,
      default: null,
      validate: {
        validator(value) {
          return value == null || value >= this.effective_from;
        },
        message: 'The end date must be on or after the start date.',
      },
    },
    rate_bands: {
      type: mongoose.Schema.Types.Mixed,
    },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = ret._id.toString();
        if (ret.price_per_kg == null && Array.isArray(ret.rate_bands)) {
          const baseBand = ret.rate_bands.find((band) => Number(band.min_weight_kg) === 0);
          if (baseBand) ret.price_per_kg = Number(baseBand.rate_per_kg);
        }
        if (!ret.effective_from) ret.effective_from = ret.created_at;
        if (ret.effective_to === undefined) ret.effective_to = null;
        delete ret._id;
        delete ret.__v;
        delete ret.rate_bands;
        return ret;
      },
    },
  }
);

supplierItemPriceSchema.index({ supplier_id: 1, scrap_item_id: 1, effective_from: 1 }, { unique: true });

export const SupplierItemPrice = mongoose.models.SupplierItemPrice
  || mongoose.model('SupplierItemPrice', supplierItemPriceSchema);
