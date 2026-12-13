-- phpMyAdmin SQL Dump
-- version 5.2.3
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Dec 13, 2026 at 02:20 PM
-- Server version: 10.11.16-MariaDB
-- PHP Version: 8.5.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `hidroponik`
--

-- --------------------------------------------------------

--
-- Table structure for table `kontrol_pompa`
--

CREATE TABLE `kontrol_pompa` (
  `id` int(11) NOT NULL,
  `mode` varchar(10) NOT NULL DEFAULT 'AUTO',
  `pompa_air` tinyint(1) NOT NULL DEFAULT 1,
  `pompa_buang` tinyint(1) NOT NULL DEFAULT 0,
  `permintaan_buang` tinyint(1) NOT NULL DEFAULT 0,
  `reset_pembuangan` tinyint(1) NOT NULL DEFAULT 0,
  `waktu_mulai_buang` datetime DEFAULT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `kontrol_pompa`
--

INSERT INTO `kontrol_pompa` (`id`, `mode`, `pompa_air`, `pompa_buang`, `permintaan_buang`, `reset_pembuangan`, `waktu_mulai_buang`, `updated_at`) VALUES
(1, 'AUTO', 1, 0, 0, 0, NULL, '2026-12-13 10:41:00');

-- --------------------------------------------------------

--
-- Table structure for table `sensor_data`
--

CREATE TABLE `sensor_data` (
  `id` int(11) NOT NULL,
  `waktu` timestamp NOT NULL DEFAULT current_timestamp(),
  `ph` float NOT NULL,
  `tds` float NOT NULL,
  `suhu` float NOT NULL,
  `klasifikasi` varchar(20) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `sensor_data`
--

INSERT INTO `sensor_data` (`id`, `waktu`, `ph`, `tds`, `suhu`, `klasifikasi`) VALUES
(1, '2026-12-13 12:54:26', 6.5, 1000, 28, 'Baik'),
(2, '2026-12-13 12:55:30', 5.5, 1200, 26, ''),
(3, '2026-12-13 12:56:06', 5.5, 1200, 26, ''),
(4, '2026-12-13 12:56:40', 5.5, 1200, 26, ''),
(5, '2026-12-13 12:57:18', 5.8, 1119, 27, '');

--
-- Indexes for dumped tables
--

--
-- Indexes for table `kontrol_pompa`
--
ALTER TABLE `kontrol_pompa`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `sensor_data`
--
ALTER TABLE `sensor_data`
  ADD PRIMARY KEY (`id`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `sensor_data`
--
ALTER TABLE `sensor_data`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
