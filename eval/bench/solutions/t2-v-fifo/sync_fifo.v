// A synchronous FIFO with 2**DEPTH_LOG2 words.
module sync_fifo #(
  parameter WIDTH = 8,
  parameter DEPTH_LOG2 = 3
) (
  input  wire                clk,
  input  wire                rst,
  input  wire                wr_en,
  input  wire [WIDTH-1:0]    wr_data,
  input  wire                rd_en,
  output reg  [WIDTH-1:0]    rd_data,
  output wire                full,
  output wire                empty,
  output reg  [DEPTH_LOG2:0] count
);

  localparam DEPTH = 1 << DEPTH_LOG2;

  reg [WIDTH-1:0]      mem [0:DEPTH-1];
  reg [DEPTH_LOG2-1:0] wr_ptr;
  reg [DEPTH_LOG2-1:0] rd_ptr;

  assign full  = (count == DEPTH);
  assign empty = (count == 0);

  wire do_write = wr_en && !full;
  wire do_read  = rd_en && !empty;

  always @(posedge clk) begin
    if (rst) begin
      wr_ptr <= 0;
      rd_ptr <= 0;
      count  <= 0;
    end else begin
      if (do_write) begin
        mem[wr_ptr] <= wr_data;
        wr_ptr <= wr_ptr + 1'b1;
      end
      if (do_read) begin
        rd_data <= mem[rd_ptr];
        rd_ptr <= rd_ptr + 1'b1;
      end
      case ({do_write, do_read})
        2'b10: count <= count + 1'b1;
        2'b01: count <= count - 1'b1;
        default: count <= count;
      endcase
    end
  end

endmodule
