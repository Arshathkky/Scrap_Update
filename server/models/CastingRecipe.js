import mongoose from 'mongoose';

const castingRecipeItemSchema = new mongoose.Schema({
  scrap_item_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ScrapItem',
    required: true,
  },
  percentage: {
    type: Number,
    required: true,
  },
  quantity_kg: {
    type: Number,
    default: 0,
  },
});

const castingRecipeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    batch_size_kg: {
      type: Number,
      default: 1000,
    },
    target_batches: {
      type: Number,
      default: 10,
    },
    is_active: {
      type: Boolean,
      default: true,
    },
    items: [castingRecipeItemSchema],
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

export const CastingRecipe = mongoose.models.CastingRecipe || mongoose.model('CastingRecipe', castingRecipeSchema);

