import mongoose from 'mongoose';

const scrapItemSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    price_per_kg: {
      type: Number,
      default: 0,
    },
    is_active: {
      type: Boolean,
      default: true,
    },
    category: {
      type: String,
      enum: ['supplier', 'inhouse'],
      default: 'supplier',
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

export const ScrapItem = mongoose.models.ScrapItem || mongoose.model('ScrapItem', scrapItemSchema);

