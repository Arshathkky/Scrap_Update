import mongoose from 'mongoose';

const vehicleSchema = new mongoose.Schema(
  {
    vehicle_number: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    driver_name: {
      type: String,
      default: null,
      trim: true,
    },
    driver_phone: {
      type: String,
      default: null,
      trim: true,
    },
    type: {
      type: String,
      enum: ['owned', 'hired', 'supplier'],
      default: 'hired',
    },
    hire_cost: {
      type: Number,
      default: 0,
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

export const Vehicle = mongoose.models.Vehicle || mongoose.model('Vehicle', vehicleSchema);

