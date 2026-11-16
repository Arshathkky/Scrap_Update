import mongoose from 'mongoose';

const consumedItemSchema = new mongoose.Schema({
  scrap_item_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ScrapItem',
  },
  scrap_item_name: String,
  quantity_kg: Number,
  percentage: Number,
});

const castingBatchRunSchema = new mongoose.Schema(
  {
    batch_number: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    recipe_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CastingRecipe',
      default: null,
    },
    batch_size_kg: {
      type: Number,
      required: true,
    },
    batches_count: {
      type: Number,
      required: true,
      default: 1,
    },
    total_weight_kg: {
      type: Number,
      required: true,
    },
    items_consumed: [consumedItemSchema],
    status: {
      type: String,
      default: 'completed',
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

export const CastingBatchRun = mongoose.models.CastingBatchRun || mongoose.model('CastingBatchRun', castingBatchRunSchema);

