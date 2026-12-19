const ROLES = ['admin', 'staff', 'user'];

const VEHICLE_TYPES = ['Two-Wheeler', 'Four-Wheeler', 'EV', 'Heavy'];

const SLOT_STATUSES = [
  'Available',
  'Reserved',
  'Occupied',
  'Under Maintenance',
  'Out of Service',
];

const RESERVATION_STATUSES = [
  'Pending',
  'Confirmed',
  'CheckedIn',
  'Completed',
  'Cancelled',
  'Expired',
];

const TRANSACTION_STATUSES = ['Active', 'Closed'];

const AUDIT_OUTCOMES = ['Success', 'Failure', 'Denied'];

module.exports = {
  ROLES,
  VEHICLE_TYPES,
  SLOT_STATUSES,
  RESERVATION_STATUSES,
  TRANSACTION_STATUSES,
  AUDIT_OUTCOMES,
};
