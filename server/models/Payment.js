import mongoose from 'mongoose';

const voucherEntrySchema = new mongoose.Schema({
  sn: Number,
  dc: { type: String, enum: ['D', 'C'], default: 'D' },
  account_head: String,
  debit: { type: Number, default: 0 },
  credit: { type: Number, default: 0 },
  narration: String,
  bill_reference: String,
});

const paymentSchema = new mongoose.Schema(
  {
    payment_number: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    payment_date: {
      type: Date,
      default: Date.now,
    },
    entity_type: {
      type: String,
      enum: ['supplier', 'hire_lorry'],
      required: true,
    },
    supplier_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
      default: null,
    },
    vehicle_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      default: null,
    },
    transaction_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    payment_type: {
      type: String,
      enum: ['part', 'full', 'advance'],
      default: 'part',
    },
    amount: {
      type: Number,
      required: true,
    },
    payment_mode: {
      type: String,
      enum: ['cash', 'bank_transfer', 'cheque', 'upi'],
      default: 'bank_transfer',
    },
    reference: {
      type: String,
      default: null,
    },
    notes: {
      type: String,
      default: null,
    },
    voucher_entries: [voucherEntrySchema],
    long_narration: {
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

export const Payment = mongoose.models.Payment || mongoose.model('Payment', paymentSchema);

