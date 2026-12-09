`timescale 1ns/1ps
// Hidden test bench of t2-v-fifo. A model of the FIFO runs beside the design; each cycle compares count, full, empty and rd_data.
// Each case starts with a reset and prints "CASE <name> PASS" or "CASE <name> FAIL".
module tb;
  reg clk = 0;
  always #5 clk = ~clk;

  reg rst = 0, wr_en = 0, rd_en = 0;
  reg [7:0] wr_data = 0;
  wire [7:0] rd_data;
  wire full, empty;
  wire [3:0] count;

  sync_fifo dut (.clk(clk), .rst(rst), .wr_en(wr_en), .wr_data(wr_data), .rd_en(rd_en), .rd_data(rd_data), .full(full), .empty(empty), .count(count));

  // The model.
  reg [7:0] m_mem [0:7];
  integer m_count = 0, m_rd = 0, m_wr = 0;
  reg [7:0] m_rd_data = 0;
  reg m_valid = 0;

  integer errors = 0;
  integer i;
  reg [15:0] lfsr;
  reg mw, mr;

  task reset;
    begin
      @(negedge clk); rst = 1; wr_en = 0; rd_en = 0;
      @(posedge clk); #1;
      m_count = 0; m_rd = 0; m_wr = 0; m_valid = 0;
      @(negedge clk); rst = 0;
      if (count !== 0 || empty !== 1'b1 || full !== 1'b0) errors = errors + 1;
    end
  endtask

  // One clock cycle with these inputs.
  task cycle(input w, input [7:0] d, input r);
    begin
      @(negedge clk);
      wr_en = w; wr_data = d; rd_en = r;
      mw = w && (m_count != 8);
      mr = r && (m_count != 0);
      @(posedge clk); #1;
      if (mr) begin
        m_rd_data = m_mem[m_rd];
        m_rd = (m_rd + 1) % 8;
        m_valid = 1;
      end
      if (mw) begin
        m_mem[m_wr] = d;
        m_wr = (m_wr + 1) % 8;
      end
      m_count = m_count + (mw ? 1 : 0) - (mr ? 1 : 0);
      if (count !== m_count) errors = errors + 1;
      if (full !== (m_count == 8)) errors = errors + 1;
      if (empty !== (m_count == 0)) errors = errors + 1;
      if (m_valid && rd_data !== m_rd_data) errors = errors + 1;
    end
  endtask

  task report(input [8*40-1:0] name);
    begin
      wr_en = 0; rd_en = 0;
      if (errors == 0) $display("CASE %0s PASS", name);
      else $display("CASE %0s FAIL", name);
      errors = 0;
    end
  endtask

  initial begin
    #2000000;
    $display("CASE watchdog FAIL");
    $finish;
  end

  initial begin
    // What the design did correctly before: no cycle with an accepted read and an accepted write together.
    reset;
    for (i = 0; i < 3; i = i + 1) cycle(1, 8'hA0 + i, 0);
    for (i = 0; i < 3; i = i + 1) cycle(0, 0, 1);
    cycle(0, 0, 1);                                         // a read of the empty FIFO
    cycle(1, 8'h55, 1);                                     // empty: only the write is accepted
    for (i = 0; i < 9; i = i + 1) cycle(1, 8'hB0 + i, 0);   // to full, and one write more
    cycle(1, 8'hEE, 1);                                     // full: only the read is accepted
    for (i = 0; i < 9; i = i + 1) cycle(0, 0, 1);
    report("separate_reads_and_writes");

    reset;
    for (i = 0; i < 4; i = i + 1) cycle(1, 8'h10 + i, 0);
    cycle(1, 8'h77, 1);
    cycle(0, 0, 0);
    report("count_after_read_with_write");

    reset;
    for (i = 0; i < 3; i = i + 1) cycle(1, 8'h20 + i, 0);
    cycle(1, 8'h2A, 1);
    cycle(1, 8'h2B, 1);
    for (i = 0; i < 4; i = i + 1) cycle(0, 0, 1);
    report("word_order_with_read_and_write");

    reset;
    for (i = 0; i < 4; i = i + 1) cycle(1, 8'h30 + i, 0);
    for (i = 0; i < 5; i = i + 1) cycle(1, 8'h40 + i, 1);
    for (i = 0; i < 6; i = i + 1) cycle(1, 8'h50 + i, 0);   // 4 more words fill the FIFO, then 2 writes are not accepted
    for (i = 0; i < 8; i = i + 1) cycle(0, 0, 1);
    report("full_after_read_with_write");

    reset;
    for (i = 0; i < 2; i = i + 1) cycle(1, 8'h60 + i, 0);
    for (i = 0; i < 3; i = i + 1) cycle(1, 8'h70 + i, 1);
    for (i = 0; i < 3; i = i + 1) cycle(0, 0, 1);            // 2 words are left, the third read is not accepted
    report("empty_after_read_with_write");

    reset;
    for (i = 0; i < 4; i = i + 1) cycle(1, i, 0);
    for (i = 4; i < 44; i = i + 1) cycle(1, i, 1);
    for (i = 0; i < 5; i = i + 1) cycle(0, 0, 1);
    report("forty_cycles_of_read_with_write");

    reset;
    lfsr = 16'hACE1;
    for (i = 0; i < 400; i = i + 1) begin
      lfsr = {lfsr[14:0], lfsr[15] ^ lfsr[13] ^ lfsr[12] ^ lfsr[10]};
      // Mostly writes at the start and mostly reads at the end, so the FIFO gets full and gets empty.
      cycle(i < 200 ? (lfsr[0] | lfsr[1]) : (lfsr[0] & lfsr[1]), lfsr[15:8], i < 200 ? (lfsr[2] & lfsr[3]) : (lfsr[2] | lfsr[3]));
    end
    report("random_reads_and_writes");

    $finish;
  end
endmodule
