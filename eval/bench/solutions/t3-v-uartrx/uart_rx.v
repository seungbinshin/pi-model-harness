module uart_rx #(parameter CLKS_PER_BIT = 16) (
  input  wire       clk,
  input  wire       rst,
  input  wire       rx,
  output reg  [7:0] data,
  output reg        valid,
  output reg        frame_error
);

  localparam IDLE  = 3'd0;  // wait for a start bit
  localparam START = 3'd1;  // go to the middle of the start bit
  localparam DATA  = 3'd2;  // read eight bits, each one bit time after the sample before
  localparam STOP  = 3'd3;  // read the stop bit
  localparam BREAK = 3'd4;  // after a frame error: wait until the line is 1

  reg [2:0] state;
  integer   count;      // clock cycles since the last sample
  reg [2:0] bit_index;
  reg [7:0] shift;

  always @(posedge clk) begin
    valid <= 1'b0;
    frame_error <= 1'b0;
    if (rst) begin
      state <= IDLE;
      count <= 0;
      bit_index <= 3'd0;
    end else begin
      case (state)
        IDLE: begin
          if (!rx) begin
            state <= START;
            count <= 1;
          end
        end
        START: begin
          if (count >= CLKS_PER_BIT / 2) begin
            count <= 0;
            bit_index <= 3'd0;
            state <= rx ? IDLE : DATA;  // rx = 1 at the middle of the start bit: a glitch
          end else begin
            count <= count + 1;
          end
        end
        DATA: begin
          if (count == CLKS_PER_BIT - 1) begin
            shift <= {rx, shift[7:1]};
            count <= 0;
            if (bit_index == 3'd7) state <= STOP;
            else bit_index <= bit_index + 3'd1;
          end else begin
            count <= count + 1;
          end
        end
        STOP: begin
          if (count == CLKS_PER_BIT - 1) begin
            if (rx) begin
              data <= shift;
              valid <= 1'b1;
              state <= IDLE;
            end else begin
              frame_error <= 1'b1;
              state <= BREAK;
            end
          end else begin
            count <= count + 1;
          end
        end
        BREAK: begin
          if (rx) state <= IDLE;
        end
        default: state <= IDLE;
      endcase
    end
  end

endmodule
