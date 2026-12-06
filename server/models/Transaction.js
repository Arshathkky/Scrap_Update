import mongoose from 'mongoose';

const transactionItemSchema = new mongoose.Schema(
  {
    scrap_item_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScrapItem',
      required: true,
    },
    supplier_weight: {
      type: Number,
      default: 0,
    },
    scale2_weight: {
      type: Number,
      default: 0,
    },
    final_weight: {
      type: Number,
      default: 0,
    },
    short_weight: {
      type: Number,
      default: 0,
    },
    short_weight_override: {
      type: Number,
      default: null,
    },
    return_weight: {
      type: Number,
      default: 0,
    },
    dust_weight: {
      type: Number,
      default: 0,
    },
    bag_weight: {
      type: Number,
      default: 0,
    },
    overall_deduction: {
      type: Number,
      default: 0,
    },
    payable_weight: {
      type: Number,
      default: 0,
    },
    price_per_kg: {
      type: Number,
      default: 0,
    },
    supplier_price_band_rate: {
      type: Number,
      default: null,
    },
    supplier_item_price_rate: {
      type: Number,
      default: null,
    },
    amount: {
      type: Number,
      default: 0,
    },
    pay_dust: {
      type: Boolean,
      default: false,
    },
    pay_short: {
      type: Boolean,
      default: false,
    },
    hire_cost_share: {
      type: Number,
      default: 0,
    },
    parts_data: [
      {
        part_number: Number,
        gross_weight: Number,
        deduction: Number,
        net_weight: Number,
      },
    ],
  },
  {
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        delete ret._id;
        return ret;
      },
    },
  }
);

const transactionSchema = new mongoose.Schema(
  {
    transaction_number: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    supplier_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
      required: true,
    },
    vehicle_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      default: null,
    },
    vehicle_source: {
      type: String,
      enum: ['owned', 'hired', 'supplier', 'none'],
      default: 'hired',
    },
    request_date: {
      type: Date,
      default: Date.now,
    },
    collection_date: {
      type: Date,
      default: null,
    },
    first_weight: {
      type: Number,
      default: 0,
    },
    second_weight: {
      type: Number,
      default: 0,
    },
    common_weight: {
      type: Number,
      default: 0,
    },
    scale2_completed: {
      type: Boolean,
      default: false,
    },
    scale3_completed: {
      type: Boolean,
      default: false,
    },
    final_weight: {
      type: Number,
      default: 0,
    },
    total_short: {
      type: Number,
      default: 0,
    },
    total_return: {
      type: Number,
      default: 0,
    },
    total_dust: {
      type: Number,
      default: 0,
    },
    total_bag: {
      type: Number,
      default: 0,
    },
    hire_cost: {
      type: Number,
      default: 0,
    },
    hire_cost_rate: {
      type: Number,
      default: 15,
    },
    is_custom_hire_cost: {
      type: Boolean,
      default: false,
    },
    total_amount: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: [
        'request_received',
        'vehicle_arranged',
        'in_transit',
        'collected',
        'first_weighing',
        'second_weighing',
        'finalizing',
        'completed',
        'cancelled',
      ],
      default: 'request_received',
    },
    notes: {
      type: String,
      default: null,
    },
    return_status: {
      type: String,
      enum: ['pending', 'loaded', 'returned'],
      default: 'pending',
    },
    return_loaded_at: {
      type: Date,
      default: null,
    },
    return_notes: {
      type: String,
      default: null,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    transaction_items: [transactionItemSchema],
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

export const Transaction = mongoose.models.Transaction || mongoose.model('Transaction', transactionSchema);

