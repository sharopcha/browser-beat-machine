import 'package:flutter/material.dart';

class DisplayScreen extends StatelessWidget {
  const DisplayScreen({Key? key}) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      height: 180,
      margin: const EdgeInsets.symmetric(horizontal: 16),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFF000000),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: const Color(0xFF222222)),
        boxShadow: const [
          BoxShadow(
            color: Colors.black54,
            blurRadius: 10,
            offset: Offset(0, 4),
          )
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: const Color(0xFF3B82F6),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: const Text(
                  'Wavetable',
                  style: TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.bold),
                ),
              ),
              const Text(
                'Minor · C · 120 BPM',
                style: TextStyle(color: Color(0xFF666666), fontSize: 10),
              ),
            ],
          ),
          const Spacer(),
          // Mock wavetable parameters
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: [
              _buildParam('Oscillator', '1·2', '2.5 Mix'),
              _buildParam('Table', 'Squarely', ''),
              _buildParam('Position', '51', '%'),
              _buildParam('Filter Type', 'LP24', ''),
              _buildParam('Frequency', '3.3', 'kHz'),
              _buildParam('Resonance', '0.0', '%'),
              _buildParam('Mod Time', '26', '%'),
              _buildParam('Mod Amt', '68', '%'),
            ],
          ),
          const Spacer(),
          // Mock track names
          const Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: [
              Text('1-808s', style: TextStyle(color: Colors.white, fontSize: 9)),
              Text('2-O Pads', style: TextStyle(color: Color(0xFF60A5FA), fontSize: 9)),
              Text('3-Reece', style: TextStyle(color: Color(0xFFA78BFA), fontSize: 9)),
              Text('4-Bass', style: TextStyle(color: Color(0xFF38BDF8), fontSize: 9)),
              Text('5-Vocal', style: TextStyle(color: Color(0xFF4ADE80), fontSize: 9)),
              Text('6-FX', style: TextStyle(color: Color(0xFF60A5FA), fontSize: 9)),
              Text('7-MoogPhatty', style: TextStyle(color: Color(0xFF4ADE80), fontSize: 9)),
              Text('8-Drum Machine', style: TextStyle(color: Color(0xFFFB923C), fontSize: 9)),
            ],
          )
        ],
      ),
    );
  }

  Widget _buildParam(String title, String value, String unit) {
    return Column(
      children: [
        Text(title, style: const TextStyle(color: Color(0xFFAAAAaa), fontSize: 9)),
        const SizedBox(height: 4),
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Text(value, style: const TextStyle(color: Color(0xFF60A5FA), fontSize: 16, fontWeight: FontWeight.w500)),
            if (unit.isNotEmpty) const SizedBox(width: 2),
            if (unit.isNotEmpty) Text(unit, style: const TextStyle(color: Color(0xFF60A5FA), fontSize: 9)),
          ],
        )
      ],
    );
  }
}
