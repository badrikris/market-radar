-- Figures reported by the trade press get their own method.
alter table market_size_estimates drop constraint if exists market_size_estimates_method_check;
alter table market_size_estimates add constraint market_size_estimates_method_check
  check (method in ('report_est', 'our_est', 'top_down', 'bottom_up', 'academic', 'filing', 'press'));
