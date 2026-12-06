import mongoose from 'mongoose';

const printTemplateSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    areas_order: {
      type: [String],
      required: true,
    },
    selected_areas: {
      type: [String],
      required: true,
    },
    selected_fields: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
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

printTemplateSchema.index({ created_by: 1, name: 1 }, { unique: true });

export const PrintTemplate = mongoose.models.PrintTemplate || mongoose.model('PrintTemplate', printTemplateSchema);
