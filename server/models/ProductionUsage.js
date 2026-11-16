import mongoose from 'mongoose';

const productionUsageSchema = new mongoose.Schema(
  {
    scrap_item_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScrapItem',
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
    },
    reference: {
      type: String,
      default: null,
    },
    notes: {
      type: String,
      default: null,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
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

export const ProductionUsage = mongoose.models.ProductionUsage || mongoose.model('ProductionUsage', productionUsageSchema);

